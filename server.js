const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const CONTEST_FILE = path.join(DATA_DIR, 'contest.json');

const MAX_BODY_BYTES = 1 * 1024 * 1024; // 1 MB
const MAX_OUTPUT_BYTES = 256 * 1024; // 256 KB
const COMPILE_TIMEOUT_MS = 10000;
const DEFAULT_RUN_TIMEOUT_MS = 2000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

let compilerPath = 'gcc';
let compilerVersion = 'GCC';

function detectCompiler() {
  return new Promise((resolve) => {
    execFile(compilerPath, ['--version'], { timeout: 5000 }, (err, stdout, stderr) => {
      if (!err && stdout) {
        compilerVersion = stdout.split(/\r?\n/)[0].trim();
        return resolve(true);
      }
      if (process.platform === 'win32' && fs.existsSync('C:\\MinGW\\bin\\gcc.exe')) {
        compilerPath = 'C:\\MinGW\\bin\\gcc.exe';
        execFile(compilerPath, ['--version'], { timeout: 5000 }, (err2, stdout2) => {
          if (!err2 && stdout2) {
            compilerVersion = stdout2.split(/\r?\n/)[0].trim();
            return resolve(true);
          }
          compilerVersion = 'Not detected';
          resolve(false);
        });
      } else {
        compilerVersion = (stderr || 'Not detected').split(/\r?\n/)[0].trim();
        resolve(false);
      }
    });
  });
}

function readContest() {
  try {
    const raw = fs.readFileSync(CONTEST_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.problems)) parsed.problems = [];
    return parsed;
  } catch (err) {
    return {
      title: 'C Lab External Practice Contest',
      subtitle: 'Add your lab questions and test cases to practice under exam conditions.',
      durationMinutes: 120,
      problems: [],
    };
  }
}

function writeContest(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = CONTEST_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, CONTEST_FILE);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function normalizeOutput(str) {
  return String(str ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '');
}

function killProcessTree(proc) {
  if (!proc || !proc.pid) return;
  if (process.platform === 'win32') {
    execFile('taskkill', ['/T', '/F', '/PID', String(proc.pid)], { timeout: 3000 }, () => {});
  }
  try {
    proc.kill('SIGKILL');
  } catch {
    // ignore
  }
}

function compileC(code) {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const workDir = path.join(os.tmpdir(), 'c-lab-runner-' + id);
    const srcFile = path.join(workDir, 'solution.c');
    const exeName = process.platform === 'win32' ? 'solution.exe' : 'solution';
    const exeFile = path.join(workDir, exeName);

    try {
      fs.mkdirSync(workDir, { recursive: true });
      fs.writeFileSync(srcFile, code, 'utf8');
    } catch (err) {
      return resolve({
        ok: false,
        workDir,
        exeFile,
        error: 'Failed to prepare workspace: ' + err.message,
        warnings: '',
        compileTimeMs: 0,
      });
    }

    const start = process.hrtime.bigint();
    const args = ['-std=c17', '-O2', '-Wall', '-Wextra', srcFile, '-o', exeFile, '-lm'];
    const child = spawn(compilerPath, args, {
      cwd: workDir,
      windowsHide: true,
    });

    let stderr = '';
    let stdout = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
    }, COMPILE_TIMEOUT_MS);

    child.stdout.on('data', (d) => {
      if (stdout.length < MAX_OUTPUT_BYTES) stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      if (stderr.length < MAX_OUTPUT_BYTES) stderr += d.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      const compileTimeMs = Number(process.hrtime.bigint() - start) / 1e6;
      resolve({
        ok: false,
        workDir,
        exeFile,
        error: `Could not launch compiler (${compilerPath}): ${err.message}`,
        warnings: '',
        compileTimeMs: Math.round(compileTimeMs),
      });
    });

    child.on('close', (exitCode) => {
      clearTimeout(timer);
      const compileTimeMs = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
      // Strip temp path prefix for cleaner error messages
      const cleanDiag = (stderr + (stdout ? '\n' + stdout : ''))
        .replaceAll(srcFile, 'solution.c')
        .replaceAll(workDir + path.sep, '')
        .trim();

      if (timedOut) {
        return resolve({
          ok: false,
          workDir,
          exeFile,
          error: `Compilation timed out after ${COMPILE_TIMEOUT_MS} ms.`,
          warnings: '',
          compileTimeMs,
        });
      }

      if (exitCode !== 0 || !fs.existsSync(exeFile)) {
        return resolve({
          ok: false,
          workDir,
          exeFile,
          error: cleanDiag || `Compilation failed with exit code ${exitCode}.`,
          warnings: '',
          compileTimeMs,
        });
      }

      resolve({
        ok: true,
        workDir,
        exeFile,
        error: '',
        warnings: cleanDiag,
        compileTimeMs,
      });
    });
  });
}

function runExecutable(exeFile, workDir, stdin, timeoutMs = DEFAULT_RUN_TIMEOUT_MS, cliArgs = []) {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint();
    const safeArgs = Array.isArray(cliArgs) ? cliArgs.map((a) => String(a)) : [];
    const child = spawn(exeFile, safeArgs, {
      cwd: workDir,
      windowsHide: true,
    });

    let stdoutBuf = Buffer.alloc(0);
    let stderrBuf = Buffer.alloc(0);
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let timedOut = false;
    let settled = false;

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      if (stdoutBuf.length < MAX_OUTPUT_BYTES) {
        const remaining = MAX_OUTPUT_BYTES - stdoutBuf.length;
        stdoutBuf = Buffer.concat([stdoutBuf, chunk.subarray(0, remaining)]);
        if (chunk.length > remaining) stdoutTruncated = true;
      } else {
        stdoutTruncated = true;
      }
    });

    child.stderr.on('data', (chunk) => {
      if (stderrBuf.length < MAX_OUTPUT_BYTES) {
        const remaining = MAX_OUTPUT_BYTES - stderrBuf.length;
        stderrBuf = Buffer.concat([stderrBuf, chunk.subarray(0, remaining)]);
        if (chunk.length > remaining) stderrTruncated = true;
      } else {
        stderrTruncated = true;
      }
    });

    child.stdin.on('error', () => {
      // Process may close stdin early
    });

    if (stdin !== undefined && stdin !== null && String(stdin).length > 0) {
      try {
        child.stdin.write(String(stdin));
      } catch {
        // ignore
      }
    }
    try {
      child.stdin.end();
    } catch {
      // ignore
    }

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };

    child.on('error', (err) => {
      const runtimeMs = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
      finish({
        status: 'RE',
        stdout: stdoutBuf.toString('utf8'),
        stderr: err.message,
        exitCode: null,
        runtimeMs,
        timedOut: false,
        outputTruncated: stdoutTruncated || stderrTruncated,
      });
    });

    child.on('close', (exitCode, signal) => {
      const runtimeMs = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
      let status = 'OK';
      if (timedOut) {
        status = 'TLE';
      } else if (exitCode !== 0) {
        status = 'RE';
      }
      let stdout = stdoutBuf.toString('utf8');
      let stderr = stderrBuf.toString('utf8');
      if (stdoutTruncated) stdout += '\n...[Output truncated at 256 KB]';
      if (stderrTruncated) stderr += '\n...[Stderr truncated at 256 KB]';
      finish({
        status,
        stdout,
        stderr,
        exitCode,
        signal: signal || null,
        runtimeMs,
        timedOut,
        outputTruncated: stdoutTruncated || stderrTruncated,
      });
    });
  });
}

function cleanupWorkDir(workDir) {
  if (!workDir) return;
  try {
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch {
    // ignore Windows locked exe cleanup error
  }
}

function slugify(str) {
  return String(str || 'problem')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'problem';
}

function serveStatic(reqPath, res) {
  let cleanPath = reqPath === '/' ? '/index.html' : reqPath;
  cleanPath = path.normalize(cleanPath).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, cleanPath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method.toUpperCase();

  try {
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        compiler: compilerVersion,
        compilerPath,
        platform: process.platform,
      });
    }

    if (method === 'GET' && pathname === '/api/contest') {
      const contest = readContest();
      return sendJson(res, 200, contest);
    }

    if (method === 'PUT' && pathname === '/api/contest/settings') {
      const body = await parseJsonBody(req);
      const contest = readContest();
      if (typeof body.title === 'string' && body.title.trim()) {
        contest.title = body.title.trim();
      }
      if (typeof body.subtitle === 'string') {
        contest.subtitle = body.subtitle.trim();
      }
      if (Number.isFinite(Number(body.durationMinutes)) && Number(body.durationMinutes) > 0) {
        contest.durationMinutes = Math.min(600, Math.round(Number(body.durationMinutes)));
      }
      writeContest(contest);
      return sendJson(res, 200, contest);
    }

    if (method === 'POST' && pathname === '/api/contest/problems') {
      const body = await parseJsonBody(req);
      if (!body.title || !String(body.title).trim()) {
        return sendJson(res, 400, { error: 'Problem title is required.' });
      }
      const contest = readContest();
      let baseId = slugify(body.id || body.title);
      let id = baseId;
      let counter = 2;
      while (contest.problems.some((p) => p.id === id)) {
        id = `${baseId}-${counter++}`;
      }
      const problem = {
        id,
        title: String(body.title).trim(),
        difficulty: ['Easy', 'Medium', 'Hard'].includes(body.difficulty) ? body.difficulty : 'Easy',
        points: Math.max(10, Math.min(1000, Number(body.points) || 100)),
        timeLimitMs: Math.max(250, Math.min(10000, Number(body.timeLimitMs) || DEFAULT_RUN_TIMEOUT_MS)),
        tags: Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean) : [],
        statement: String(body.statement || '').trim(),
        inputFormat: String(body.inputFormat || '').trim(),
        outputFormat: String(body.outputFormat || '').trim(),
        constraints: String(body.constraints || '').trim(),
        hint: String(body.hint || '').trim(),
        starterCode:
          typeof body.starterCode === 'string' && body.starterCode.trim()
            ? body.starterCode
            : '#include <stdio.h>\n\nint main(void) {\n    // Write your solution here\n    \n    return 0;\n}\n',
        testCases: Array.isArray(body.testCases)
          ? body.testCases.map((tc, i) => ({
              label: tc.label ? String(tc.label) : `Test Case ${i + 1}`,
              input: String(tc.input ?? ''),
              expected: String(tc.expected ?? ''),
              hidden: Boolean(tc.hidden),
              ...(Array.isArray(tc.args) && tc.args.length ? { args: tc.args.map((a) => String(a)) } : {}),
            }))
          : [],
      };
      contest.problems.push(problem);
      writeContest(contest);
      return sendJson(res, 201, { problem, contest });
    }

    if (method === 'PUT' && pathname.startsWith('/api/contest/problems/')) {
      const problemId = decodeURIComponent(pathname.slice('/api/contest/problems/'.length));
      const body = await parseJsonBody(req);
      const contest = readContest();
      const idx = contest.problems.findIndex((p) => p.id === problemId);
      if (idx === -1) {
        return sendJson(res, 404, { error: 'Problem not found.' });
      }
      const existing = contest.problems[idx];
      contest.problems[idx] = {
        ...existing,
        title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : existing.title,
        difficulty: ['Easy', 'Medium', 'Hard'].includes(body.difficulty) ? body.difficulty : existing.difficulty,
        points: body.points !== undefined ? Math.max(10, Math.min(1000, Number(body.points) || existing.points)) : existing.points,
        timeLimitMs: body.timeLimitMs !== undefined ? Math.max(250, Math.min(10000, Number(body.timeLimitMs) || existing.timeLimitMs)) : existing.timeLimitMs,
        tags: Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean) : existing.tags,
        statement: body.statement !== undefined ? String(body.statement).trim() : existing.statement,
        inputFormat: body.inputFormat !== undefined ? String(body.inputFormat).trim() : existing.inputFormat,
        outputFormat: body.outputFormat !== undefined ? String(body.outputFormat).trim() : existing.outputFormat,
        constraints: body.constraints !== undefined ? String(body.constraints).trim() : existing.constraints,
        hint: body.hint !== undefined ? String(body.hint).trim() : existing.hint,
        starterCode: typeof body.starterCode === 'string' ? body.starterCode : existing.starterCode,
        testCases: Array.isArray(body.testCases)
          ? body.testCases.map((tc, i) => ({
              label: tc.label ? String(tc.label) : `Test Case ${i + 1}`,
              input: String(tc.input ?? ''),
              expected: String(tc.expected ?? ''),
              hidden: Boolean(tc.hidden),
              ...(Array.isArray(tc.args) && tc.args.length ? { args: tc.args.map((a) => String(a)) } : {}),
            }))
          : existing.testCases,
      };
      writeContest(contest);
      return sendJson(res, 200, { problem: contest.problems[idx], contest });
    }

    if (method === 'DELETE' && pathname.startsWith('/api/contest/problems/')) {
      const problemId = decodeURIComponent(pathname.slice('/api/contest/problems/'.length));
      const contest = readContest();
      const idx = contest.problems.findIndex((p) => p.id === problemId);
      if (idx === -1) {
        return sendJson(res, 404, { error: 'Problem not found.' });
      }
      contest.problems.splice(idx, 1);
      writeContest(contest);
      return sendJson(res, 200, { ok: true, contest });
    }

    if (method === 'POST' && pathname === '/api/run') {
      const body = await parseJsonBody(req);
      const code = String(body.code ?? '');
      const stdin = String(body.stdin ?? '');
      const timeoutMs = Math.max(250, Math.min(10000, Number(body.timeoutMs) || DEFAULT_RUN_TIMEOUT_MS));

      if (!code.trim()) {
        return sendJson(res, 400, { error: 'Source code is empty.' });
      }

      const compiled = await compileC(code);
      try {
        if (!compiled.ok) {
          return sendJson(res, 200, {
            verdict: 'CE',
            compileError: compiled.error,
            warnings: '',
            compileTimeMs: compiled.compileTimeMs,
            runtimeMs: 0,
            stdout: '',
            stderr: '',
            exitCode: null,
          });
        }

        const cliArgs = Array.isArray(body.args) ? body.args.map((a) => String(a)) : [];
        const runResult = await runExecutable(compiled.exeFile, compiled.workDir, stdin, timeoutMs, cliArgs);
        return sendJson(res, 200, {
          verdict: runResult.status,
          compileError: '',
          warnings: compiled.warnings,
          compileTimeMs: compiled.compileTimeMs,
          runtimeMs: runResult.runtimeMs,
          stdout: runResult.stdout,
          stderr: runResult.stderr,
          exitCode: runResult.exitCode,
          timedOut: runResult.timedOut,
        });
      } finally {
        cleanupWorkDir(compiled.workDir);
      }
    }

    if (method === 'POST' && pathname === '/api/submit') {
      const body = await parseJsonBody(req);
      const code = String(body.code ?? '');
      const problemId = String(body.problemId ?? '');

      if (!code.trim()) {
        return sendJson(res, 400, { error: 'Source code is empty.' });
      }

      const contest = readContest();
      const problem = contest.problems.find((p) => p.id === problemId);
      if (!problem) {
        return sendJson(res, 404, { error: 'Problem not found.' });
      }
      if (!problem.testCases || problem.testCases.length === 0) {
        return sendJson(res, 400, { error: 'This problem has no test cases yet.' });
      }

      const timeoutMs = Math.max(250, Math.min(10000, Number(problem.timeLimitMs) || DEFAULT_RUN_TIMEOUT_MS));
      const compiled = await compileC(code);
      try {
        if (!compiled.ok) {
          return sendJson(res, 200, {
            verdict: 'CE',
            passedCount: 0,
            totalCount: problem.testCases.length,
            score: 0,
            maxScore: problem.points || 100,
            compileTimeMs: compiled.compileTimeMs,
            maxRuntimeMs: 0,
            compileError: compiled.error,
            warnings: '',
            results: [],
          });
        }

        const results = [];
        let passedCount = 0;
        let maxRuntimeMs = 0;
        let overallVerdict = 'AC';

        for (let i = 0; i < problem.testCases.length; i++) {
          const tc = problem.testCases[i];
          const cliArgs = Array.isArray(tc.args) ? tc.args : [];
        const runResult = await runExecutable(compiled.exeFile, compiled.workDir, tc.input, timeoutMs, cliArgs);
          if (runResult.runtimeMs > maxRuntimeMs) maxRuntimeMs = runResult.runtimeMs;

          let status = 'AC';
          if (runResult.status === 'TLE') {
            status = 'TLE';
          } else if (runResult.status === 'RE') {
            status = 'RE';
          } else {
            const actualNorm = normalizeOutput(runResult.stdout);
            const expectedNorm = normalizeOutput(tc.expected);
            if (actualNorm !== expectedNorm) {
              status = 'WA';
            }
          }

          if (status === 'AC') {
            passedCount++;
          } else if (overallVerdict === 'AC') {
            overallVerdict = status;
          }

          results.push({
            index: i + 1,
            label: tc.label || `Test Case ${i + 1}`,
            hidden: Boolean(tc.hidden),
            status,
            runtimeMs: runResult.runtimeMs,
            exitCode: runResult.exitCode,
            args: tc.hidden ? null : (Array.isArray(tc.args) && tc.args.length ? tc.args : null),
            input: tc.hidden ? null : tc.input,
            expected: tc.hidden ? null : tc.expected,
            actual: tc.hidden ? null : runResult.stdout,
            stderr: tc.hidden ? (runResult.stderr ? 'Runtime error output hidden for secret test case.' : '') : runResult.stderr,
          });
        }

        const maxScore = problem.points || 100;
        const score = Math.round((passedCount / problem.testCases.length) * maxScore);

        return sendJson(res, 200, {
          verdict: overallVerdict,
          passedCount,
          totalCount: problem.testCases.length,
          score,
          maxScore,
          compileTimeMs: compiled.compileTimeMs,
          maxRuntimeMs,
          compileError: '',
          warnings: compiled.warnings,
          results,
        });
      } finally {
        cleanupWorkDir(compiled.workDir);
      }
    }

    if (method === 'GET' && !pathname.startsWith('/api/')) {
      return serveStatic(pathname, res);
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('[Server error]', err);
    return sendJson(res, 400, { error: err.message || 'Bad request' });
  }
});

detectCompiler().then(() => {
  server.listen(PORT, HOST, () => {
    console.log(`C Lab Practice Arena running locally at http://localhost:${PORT}`);
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name] || []) {
        if (net.family === 'IPv4' && !net.internal) {
          console.log(`Tablet / LAN URL (${name}): http://${net.address}:${PORT}`);
        }
      }
    }
    console.log(`Compiler: ${compilerVersion} (${compilerPath})`);
  });
});
