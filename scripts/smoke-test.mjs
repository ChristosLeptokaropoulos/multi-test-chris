import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const port = 4173;
const beta = String.fromCharCode(0x03b2);

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function wait(ms) {
  return new Promise((resolveWait) => setTimeout(resolveWait, ms));
}

function waitForExit(process, timeoutMs = 3000) {
  return new Promise((resolveExit) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolveExit();
      }
    };
    process.once("exit", done);
    setTimeout(done, timeoutMs);
  });
}

function startServer() {
  const server = createServer((request, response) => {
    const url = new URL(request.url || "/", `http://127.0.0.1:${port}`);
    if (url.pathname === "/favicon.ico") {
      response.writeHead(204);
      response.end();
      return;
    }

    const requested = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
    const filePath = normalize(join(root, requested));

    if (!filePath.startsWith(root + sep)) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }

    try {
      const body = readFileSync(filePath);
      response.writeHead(200, { "content-type": mimeTypes[extname(filePath)] || "application/octet-stream" });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end("Not found");
    }
  });

  return new Promise((resolveServer) => {
    server.listen(port, "127.0.0.1", () => resolveServer(server));
  });
}

async function fetchJson(url, retries = 50) {
  let lastError;
  for (let index = 0; index < retries; index += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return response.json();
      }
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await wait(100);
  }
  throw lastError;
}

class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.errors = [];
  }

  open() {
    return new Promise((resolveOpen, rejectOpen) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.addEventListener("open", () => resolveOpen());
      this.ws.addEventListener("error", rejectOpen);
      this.ws.addEventListener("message", (event) => this.handleMessage(event.data));
    });
  }

  handleMessage(data) {
    const message = JSON.parse(data);
    if (message.id && this.pending.has(message.id)) {
      const { resolveSend, rejectSend } = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) {
        rejectSend(new Error(message.error.message));
      } else {
        resolveSend(message.result);
      }
      return;
    }

    this.events.push(message);
    if (message.method === "Runtime.exceptionThrown") {
      this.errors.push(message.params.exceptionDetails.text || "Runtime exception");
    }
    if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
      this.errors.push(message.params.entry.text);
    }
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      this.errors.push(message.params.args.map((arg) => arg.value || arg.description || "").join(" "));
    }
  }

  send(method, params = {}) {
    const id = this.nextId;
    this.nextId += 1;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolveSend, rejectSend) => {
      this.pending.set(id, { resolveSend, rejectSend });
    });
  }

  waitFor(method, timeoutMs = 10000) {
    const existing = this.events.find((event) => event.method === method);
    if (existing) {
      return Promise.resolve(existing);
    }

    return new Promise((resolveEvent, rejectEvent) => {
      const started = Date.now();
      const timer = setInterval(() => {
        const event = this.events.find((item) => item.method === method);
        if (event) {
          clearInterval(timer);
          resolveEvent(event);
          return;
        }
        if (Date.now() - started > timeoutMs) {
          clearInterval(timer);
          rejectEvent(new Error(`Timed out waiting for ${method}`));
        }
      }, 50);
    });
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });

    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || "Evaluation failed");
    }
    return result.result.value;
  }

  close() {
    if (this.ws) {
      this.ws.close();
    }
  }
}

function browserPath() {
  const candidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ];
  return candidates.find((candidate) => existsSync(candidate));
}

async function main() {
  const server = await startServer();
  const browser = browserPath();
  assert(browser, "No local Edge or Chrome executable found.");

  const profileDir = mkdtempSync(join(tmpdir(), "quiz-smoke-"));
  const browserProcess = spawn(browser, [
    "--headless=new",
    "--disable-gpu",
    "--disable-background-networking",
    "--no-first-run",
    "--disable-default-apps",
    "--remote-debugging-port=9223",
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ], { stdio: "ignore" });

  let cdp;
  try {
    const pages = await fetchJson("http://127.0.0.1:9223/json/list");
    const page = pages.find((item) => item.type === "page");
    assert(page?.webSocketDebuggerUrl, "No debuggable browser page found.");

    cdp = new Cdp(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    await cdp.send("Page.enable");

    const loaded = cdp.waitFor("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
    await loaded;
    await wait(300);

    const home = await cdp.evaluate(`(() => ({
      lang: document.documentElement.lang,
      title: document.title,
      questionCount: window.QUESTIONS && window.QUESTIONS.length,
      cardCount: document.querySelectorAll(".test-card").length,
      mistakeDisabled: document.querySelectorAll(".test-card")[9].disabled,
      homeVisible: !document.getElementById("homeView").classList.contains("hidden")
    }))()`);

    assert(home.lang === "el", "The page language is not Greek.");
    assert(home.questionCount === 600, "The app did not load 600 questions.");
    assert(home.cardCount === 10, "The home page should show 10 test cards.");
    assert(home.mistakeDisabled === true, "The mistake test should be disabled before any mistakes exist.");
    assert(home.homeVisible === true, "The home view is not visible on load.");

    await cdp.evaluate(`document.querySelector(".test-card").click(); true`);
    await wait(200);
    const test = await cdp.evaluate(`(() => ({
      testVisible: !document.getElementById("testView").classList.contains("hidden"),
      answerCount: document.querySelectorAll("input[name='answer']").length,
      questionTextLength: document.getElementById("questionText").textContent.trim().length,
      counter: document.getElementById("questionCounter").textContent
    }))()`);

    assert(test.testVisible === true, "The test view did not open.");
    assert(test.answerCount === 4, "The first question does not show 4 answers.");
    assert(test.questionTextLength > 10, "The first question text is missing.");
    assert(test.counter.includes("#1"), "The first test did not start at question #1.");

    await cdp.evaluate(`document.querySelector("input[value='${beta}']").click(); true`);
    await wait(100);
    await cdp.evaluate(`document.getElementById("submitButton").click(); true`);
    await wait(500);

    const result = await cdp.evaluate(`(() => ({
      resultVisible: !document.getElementById("resultView").classList.contains("hidden"),
      score: document.getElementById("resultScore").textContent,
      wrongCount: document.querySelectorAll(".wrong-item").length,
      mistakeDisabled: document.getElementById("mistakeButton").disabled
    }))()`);

    assert(result.resultVisible === true, "The result view did not open.");
    assert(result.score.includes("/100"), "The result score is not for the 100-question test.");
    assert(result.wrongCount === 100, "The wrong-answer review should show 100 missed questions.");
    assert(result.mistakeDisabled === false, "The mistake-test button should be enabled after mistakes.");

    await cdp.evaluate(`document.getElementById("mistakeButton").click(); true`);
    await wait(200);
    const mistakes = await cdp.evaluate(`(() => ({
      testVisible: !document.getElementById("testView").classList.contains("hidden"),
      answerCount: document.querySelectorAll("input[name='answer']").length,
      title: document.getElementById("testTitle").textContent,
      counter: document.getElementById("questionCounter").textContent
    }))()`);

    assert(mistakes.testVisible === true, "The mistake test did not open.");
    assert(mistakes.answerCount === 4, "The mistake test does not show answer options.");
    assert(mistakes.counter.includes("100"), "The mistake test did not include saved mistakes.");

    assert(cdp.errors.length === 0, `Browser errors:\n${cdp.errors.join("\n")}`);
    console.log("Smoke test passed: app loaded, quiz flow worked, mistake test worked, no browser errors.");
  } finally {
    if (cdp) {
      cdp.close();
    }
    browserProcess.kill();
    await waitForExit(browserProcess);
    server.close();
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch (error) {
      console.warn(`Could not remove temporary browser profile: ${error.message}`);
    }
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
