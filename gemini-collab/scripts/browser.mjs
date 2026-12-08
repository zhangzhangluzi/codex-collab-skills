import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const stateDir = join(homedir(), ".local", "share", "gemini-notebook-mcp", "state");
const controlTimeoutMs = 5000;
const claimSeconds = 45;

function fail(code, detail = {}) {
  throw Object.assign(new Error(code), { code, detail });
}

function verifiedUrl(observed, expected) {
  const actual = observed ? new URL(observed) : null;
  const target = new URL(expected);
  if (actual?.hostname === "accounts.google.com") fail("LOGIN_REQUIRED");
  if (
    actual?.origin !== target.origin ||
    actual.pathname.replace(/\/$/, "") !== target.pathname ||
    actual.username || actual.password
  ) {
    fail("NOTEBOOK_MISMATCH", { location: actual ? actual.origin + actual.pathname : null });
  }
  return observed;
}

function instruction(footer) {
  return footer ? "\n\n[回读校验] 正文写完后，另起一行原样输出 " + footer + "，作为最后一行。" : "";
}

function isOwnedDraft(draft, request) {
  const prefix = request.marker + "\n\n";
  const suffix = instruction(request.reply_footer);
  if (typeof draft !== "string" || !draft.startsWith(prefix) || !draft.endsWith(suffix)) return false;
  const body = draft.slice(prefix.length, draft.length - suffix.length);
  return createHash("sha256").update(body, "utf8").digest("hex") === request.question_hash;
}

async function editorLocator(tab, request) {
  verifiedUrl(await tab.url(), request.notebook_url);
  const editor = tab.playwright.locator("textarea.query-box-input").filter({ visible: true });
  try {
    await editor.waitFor({ state: "visible", timeout: controlTimeoutMs });
  } catch {
    verifiedUrl(await tab.url(), request.notebook_url);
    fail("EDITOR_UNAVAILABLE", { visible_editors: await editor.count() });
  }
  if (await editor.count() !== 1 || !await editor.isEnabled()) fail("EDITOR_UNAVAILABLE");
  return editor;
}

// This callback runs synchronously in the selected notebook's main document.
function performPageAction({ mode, notebook_url, marker, draft, clearDraft, clickBefore }) {
  const target = new URL(notebook_url);
  const actual = new URL(document.URL);
  if (actual.hostname === "accounts.google.com") return { error: "LOGIN_REQUIRED" };
  if (
    actual.origin !== target.origin || actual.pathname.replace(/\/$/, "") !== target.pathname ||
    actual.username || actual.password
  ) return { error: "NOTEBOOK_MISMATCH" };

  const visible = (element) => element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility === "visible";
  const editors = [...document.querySelectorAll("textarea.query-box-input")].filter(visible);
  if (editors.length !== 1) return { error: "EDITOR_UNAVAILABLE" };
  const editor = editors[0];
  if (editor.matches(":disabled") || editor.readOnly) return { error: "EDITOR_UNAVAILABLE" };

  const pairs = [...document.querySelectorAll("chat-panel .chat-panel-content > .chat-message-pair")];
  const turnCount = pairs.filter((pair) => {
    const message = pair.querySelector(".from-user-message-inner-content .message-text-content");
    return message?.innerText.split("\n", 1)[0].trim() === marker;
  }).length;
  if (turnCount) return { error: "REQUEST_ALREADY_VISIBLE", turn_count: turnCount };
  if ([...document.querySelectorAll('button[aria-label="停止生成"]')].some(visible)) {
    return { error: "GENERATION_IN_PROGRESS" };
  }

  const setDraft = (text) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(editor, text);
    editor.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  };
  const observed_url = actual.href;
  if (mode === "recover") {
    let draft_state = editor.value ? "retained" : "empty";
    if (clearDraft && editor.value === clearDraft) {
      setDraft("");
      if (editor.value) return { error: "DRAFT_CLEAR_UNCONFIRMED" };
      draft_state = "cleared";
    }
    return { observed_url, turn_count: 0, generating: false, draft_state };
  }

  const buttons = [...editor.form?.querySelectorAll('button[aria-label="提交"]') ?? []].filter(visible);
  if (buttons.length !== 1) return { error: "SUBMIT_UNAVAILABLE" };
  const button = buttons[0];
  if (mode === "stage") {
    if (editor.value && editor.value !== draft) return { error: "EXISTING_DRAFT" };
    if (editor.value !== draft) setDraft(draft);
    if (editor.value !== draft) return { error: "DRAFT_CHANGED" };
    return { observed_url, draft: editor.value };
  }

  if (mode !== "submit") return { error: "ACTION_UNKNOWN" };
  if (editor.value !== draft) return { error: "DRAFT_CHANGED" };
  if (button.matches(":disabled") || button.getAttribute("aria-disabled") === "true") {
    return { error: "SUBMIT_UNAVAILABLE" };
  }
  if (Date.now() / 1000 >= clickBefore) return { error: "CLAIM_EXPIRED" };
  HTMLButtonElement.prototype.click.call(button);
  return { observed_url, click_attempted: true };
}

async function pageAction(tab, request, action) {
  const capability = await tab.capabilities.get("cdp");
  const args = { notebook_url: request.notebook_url, marker: request.marker, ...action };
  const expression = "(" + performPageAction.toString() + ")(" + JSON.stringify(args) + ")";
  const result = await capability.send("Runtime.evaluate", { expression, returnByValue: true }, {
    timeoutMs: controlTimeoutMs,
  });
  const output = result?.result?.value;
  if (result?.exceptionDetails || !output) fail("BROWSER_ACTION_UNCONFIRMED");
  return output;
}

function updateState(requestId, sql, ...parameters) {
  const filename = requestId.startsWith("G-") ? "project-requests.sqlite3" : "requests.sqlite3";
  const db = new DatabaseSync(join(stateDir, filename));
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    return db.prepare(sql).run(...parameters).changes;
  } finally {
    db.close();
  }
}

export async function stageQuestion(tab, request, question) {
  if (request.state !== "prepared" || request.state_detail) fail("REQUEST_NOT_PREPARED");
  await editorLocator(tab, request);
  const draft = request.marker + "\n\n" + question.replace(/\r\n?/g, "\n").trim() +
    instruction(request.reply_footer);
  const shot = await pageAction(tab, request, { mode: "stage", draft });
  if (shot.error) fail(shot.error, { turn_count: shot.turn_count });
  return { request_id: request.request_id, tab_id: tab.id, ...shot };
}

export async function submitQuestion(tab, stage, claim) {
  if (
    claim.state !== "claimed" || claim.can_click !== true || claim.request_id !== stage.request_id ||
    !claim.claim_token || !Number.isFinite(claim.click_before) ||
    claim.tab_id !== tab.id || stage.tab_id !== tab.id
  ) fail("CLAIM_REQUIRED");
  verifiedUrl(stage.observed_url, claim.notebook_url);
  if (!isOwnedDraft(stage.draft, claim)) fail("DRAFT_CHANGED");
  const now = Date.now() / 1000;
  const used = updateState(
    claim.request_id,
    "UPDATE requests SET state = 'dispatching', updated = ? " +
    "WHERE id = ? AND state = 'claimed' AND claim_token = ? AND claim_tab = ? AND updated > ?",
    now, claim.request_id, claim.claim_token, tab.id, now - claimSeconds,
  );
  if (used !== 1) fail("CLAIM_ALREADY_USED_OR_EXPIRED");

  let result;
  try {
    result = await pageAction(tab, claim, {
      mode: "submit", draft: stage.draft, clickBefore: Math.min(claim.click_before, now + claimSeconds),
    });
  } catch {
    fail("SUBMIT_UNCONFIRMED", { click_may_have_run: true });
  }
  if (result.error === "REQUEST_ALREADY_VISIBLE") {
    fail(result.error, { click_attempted: false, turn_count: result.turn_count });
  }
  if (result.error) {
    // The page returned before the native click. A consumed token is never restored.
    updateState(
      claim.request_id,
      "UPDATE requests SET state = 'failed_before_submit', failure = ?, updated = ?, " +
      "claim_token = NULL, claim_tab = NULL WHERE id = ? AND state = 'dispatching' AND claim_token = ?",
      result.error, Date.now() / 1000, claim.request_id, claim.claim_token,
    );
    fail(result.error, { click_attempted: false, turn_count: result.turn_count });
  }
  return result;
}

export async function inspectAbandonment(tab, request, { confirmation, clearOwned = false } = {}) {
  if (request.state !== "unconfirmed" || confirmation !== request.request_id) {
    fail("ABANDON_CONFIRMATION_REQUIRED");
  }
  if (request.abandon_after && Date.now() / 1000 < request.abandon_after) fail("ABANDON_TOO_EARLY");
  const editor = await editorLocator(tab, request);
  let clearDraft;
  if (clearOwned) {
    const actual = await editor.evaluate((element) => element.value);
    if (isOwnedDraft(actual, request)) clearDraft = actual;
  }
  const proof = await pageAction(tab, request, { mode: "recover", clearDraft });
  if (proof.error) fail(proof.error, { turn_count: proof.turn_count });
  return { request_id: request.request_id, confirmation, ...proof };
}

export async function readTurn(tab, request) {
  const turn = await tab.playwright.evaluate((marker) => {
    const editor = document.querySelector("textarea.query-box-input");
    const pairs = [...document.querySelectorAll("chat-panel .chat-panel-content > .chat-message-pair")];
    const matched = pairs.filter((pair) => {
      const question = pair.querySelector(".from-user-message-inner-content .message-text-content");
      return question?.innerText.split("\n", 1)[0].trim() === marker;
    });
    const pair = matched.length === 1 ? matched[0] : null;
    const answer = pair?.querySelector(".to-user-message-inner-content .message-text-content");
    const rendered = answer?.querySelector(":scope > labs-tailwind-doc-viewer > element-list-renderer");
    const text = rendered
      ? [...rendered.children]
        .filter((block) => block.localName !== "thinking-chain-view")
        .map((block) => block.innerText)
        .filter((block) => block?.trim())
        .join("\n\n")
      : answer?.innerText ?? "";
    const actions = pair?.querySelector(".to-user-message-card-content chat-actions");
    const enabled = (button) => Boolean(button && !button.disabled &&
      button.getAttribute("aria-disabled") !== "true" && button.getClientRects().length > 0);
    return {
      observed_url: document.URL,
      turn_marker: pair ? marker : null,
      turn_count: matched.length,
      generating: [...document.querySelectorAll('button[aria-label="停止生成"]')]
        .some((button) => button.getClientRects().length > 0),
      has_waiting_draft: editor?.value.split("\n", 1)[0] === marker,
      actions_ready: enabled(actions?.querySelector(".xap-copy-to-clipboard button")) &&
        enabled(actions?.querySelector('button[aria-label="对回答好评"]')) &&
        enabled(actions?.querySelector('button[aria-label="对回答差评"]')),
      text,
    };
  }, request.marker, { timeout: controlTimeoutMs });
  verifiedUrl(turn.observed_url, request.notebook_url);
  return turn;
}

export async function waitForReply(tab, request, { timeoutMs = 120_000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let previousText = "";
  let stableSince = 0;
  let sawGeneration = false;
  while (true) {
    const turn = await readTurn(tab, request);
    const now = Date.now();
    sawGeneration ||= turn.generating;
    if (turn.turn_count > 1) fail("DUPLICATE_TURN", { turn_count: turn.turn_count });
    const visibleText = turn.text.trimEnd();
    const footer = request.reply_footer;
    const footerStart = footer ? visibleText.length - footer.length : -1;
    // The notebook can render a soft line break between the body and footer as a space.
    const footerReady = !footer || (
      footerStart > 0 && visibleText.endsWith(footer) && /\s/u.test(visibleText[footerStart - 1])
    );
    const text = footer && footerReady ? visibleText.slice(0, footerStart).trimEnd() : visibleText;
    const ready = turn.turn_count === 1 && turn.actions_ready && !turn.generating;
    if (ready && footerReady && text.trim()) {
      if (visibleText !== previousText) {
        previousText = visibleText;
        stableSince = now;
      }
      const replyChars = [...text].length;
      const stableForMs = replyChars >= 1000 ? 5000 : 3000;
      if (now - stableSince >= stableForMs && now <= deadline) {
        return {
          observed_url: turn.observed_url,
          turn_marker: turn.turn_marker,
          turn_count: turn.turn_count,
          reply_chars: replyChars,
          reply_footer: request.reply_footer ?? null,
          text,
        };
      }
    } else {
      previousText = "";
      stableSince = 0;
    }
    if (now >= deadline) {
      const detail = {
        turn_count: turn.turn_count,
        generating: turn.generating,
        saw_generation: sawGeneration,
        actions_ready: turn.actions_ready,
        footer_ready: footerReady,
        has_waiting_draft: turn.has_waiting_draft,
      };
      if (ready && text.trim() && !footerReady) fail("REPLY_FOOTER_MISSING", detail);
      if (turn.turn_count === 1) fail("REPLY_TIMEOUT", detail);
      if (turn.has_waiting_draft) fail("DRAFT_RESTORED", detail);
      fail("SUBMISSION_TIMEOUT", detail);
    }
    await tab.playwright.waitForTimeout(Math.min(650, deadline - now));
  }
}
