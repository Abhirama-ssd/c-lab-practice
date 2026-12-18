(() => {
  'use strict';

  const STORAGE_KEYS = {
    drafts: 'c_lab_drafts_v1',
    submissions: 'c_lab_submissions_v1',
    timer: 'c_lab_timer_v1',
    fontSize: 'c_lab_fontsize_v1',
    scratchpad: 'c_lab_scratchpad_v1',
  };

  const DEFAULT_SCRATCHPAD_CODE = `#include <stdio.h>

int main(void) {
    printf("Hello, C Lab External!\\n");
    return 0;
}
`;

  const state = {
    contest: { title: 'C Lab External — Practice Contest', subtitle: '', durationMinutes: 120, problems: [] },
    selectedProblemId: null,
    scratchpadMode: false,
    editingProblemId: null,
    drafts: loadJson(STORAGE_KEYS.drafts, {}),
    submissions: loadJson(STORAGE_KEYS.submissions, {}),
    scratchpadCode: localStorage.getItem(STORAGE_KEYS.scratchpad) || DEFAULT_SCRATCHPAD_CODE,
    fontSize: Number(localStorage.getItem(STORAGE_KEYS.fontSize)) || 14,
    timer: loadJson(STORAGE_KEYS.timer, { remainingSec: 7200, running: false, durationSec: 7200 }),
    timerInterval: null,
    busy: false,
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const el = {
    contestTitle: $('contestTitle'),
    compilerDot: $('compilerDot'),
    compilerStatus: $('compilerStatus'),
    timerPill: $('timerPill'),
    timerDisplay: $('timerDisplay'),
    timerToggleBtn: $('timerToggleBtn'),
    timerResetBtn: $('timerResetBtn'),
    solvedCount: $('solvedCount'),
    totalScore: $('totalScore'),
    toggleSidebarBtn: $('toggleSidebarBtn'),
    sidebar: $('sidebar'),
    sidebarBackdrop: $('sidebarBackdrop'),
    symbolBar: $('symbolBar'),
    problemList: $('problemList'),
    refreshContestBtn: $('refreshContestBtn'),
    exportBtn: $('exportBtn'),
    scratchpadBtn: $('scratchpadBtn'),
    scratchpadBadge: $('scratchpadBadge'),
    addProblemBtn: $('addProblemBtn'),
    settingsBtn: $('settingsBtn'),
    problemActions: $('problemActions'),
    editProblemBtn: $('editProblemBtn'),
    deleteProblemBtn: $('deleteProblemBtn'),
    descriptionTab: $('descriptionTab'),
    submissionsTab: $('submissionsTab'),
    problemContent: $('problemContent'),
    submissionsList: $('submissionsList'),
    subCountBadge: $('subCountBadge'),
    draftStatus: $('draftStatus'),
    fontDecBtn: $('fontDecBtn'),
    fontIncBtn: $('fontIncBtn'),
    fontSizeLabel: $('fontSizeLabel'),
    copyCodeBtn: $('copyCodeBtn'),
    resetCodeBtn: $('resetCodeBtn'),
    runBtn: $('runBtn'),
    submitBtn: $('submitBtn'),
    runSpinner: $('runSpinner'),
    submitSpinner: $('submitSpinner'),
    codeEditor: $('codeEditor'),
    editorGutter: $('editorGutter'),
    editorHighlight: $('editorHighlight'),
    editorHighlightCode: $('editorHighlightCode'),
    cursorPos: $('cursorPos'),
    sampleQuickBtns: $('sampleQuickBtns'),
    customInput: $('customInput'),
    clearInputBtn: $('clearInputBtn'),
    consoleInputTab: $('consoleInputTab'),
    consoleOutputTab: $('consoleOutputTab'),
    consoleTestsTab: $('consoleTestsTab'),
    runOutputContent: $('runOutputContent'),
    testResultsContent: $('testResultsContent'),
    testResultBadge: $('testResultBadge'),
    // Modals
    problemModal: $('problemModal'),
    problemModalTitle: $('problemModalTitle'),
    problemForm: $('problemForm'),
    closeProblemModalBtn: $('closeProblemModalBtn'),
    cancelProblemModalBtn: $('cancelProblemModalBtn'),
    pfTitle: $('pfTitle'),
    pfDifficulty: $('pfDifficulty'),
    pfPoints: $('pfPoints'),
    pfTimeLimit: $('pfTimeLimit'),
    pfTags: $('pfTags'),
    pfStatement: $('pfStatement'),
    pfInputFormat: $('pfInputFormat'),
    pfOutputFormat: $('pfOutputFormat'),
    pfConstraints: $('pfConstraints'),
    pfHint: $('pfHint'),
    pfStarterCode: $('pfStarterCode'),
    addTcRowBtn: $('addTcRowBtn'),
    tcRowsContainer: $('tcRowsContainer'),
    settingsModal: $('settingsModal'),
    settingsForm: $('settingsForm'),
    closeSettingsModalBtn: $('closeSettingsModalBtn'),
    cancelSettingsModalBtn: $('cancelSettingsModalBtn'),
    sfTitle: $('sfTitle'),
    sfSubtitle: $('sfSubtitle'),
    sfDuration: $('sfDuration'),
    resetProgressBtn: $('resetProgressBtn'),
    toastContainer: $('toastContainer'),
    splitContainer: $('splitContainer'),
    leftPane: $('leftPane'),
    resizerV: $('resizerV'),
    resizerH: $('resizerH'),
    consolePane: $('consolePane'),
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore storage quota
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(message, type = 'ok') {
    const node = document.createElement('div');
    node.className = `toast ${type}`;
    node.textContent = message;
    el.toastContainer.appendChild(node);
    setTimeout(() => node.remove(), 3200);
  }

  // Single-pass C syntax highlighter
  const C_KEYWORDS = new Set([
    'auto', 'break', 'case', 'const', 'continue', 'default', 'do', 'else',
    'enum', 'extern', 'for', 'goto', 'if', 'inline', 'register', 'restrict',
    'return', 'sizeof', 'static', 'struct', 'switch', 'typedef', 'union',
    'volatile', 'while', '_Alignas', '_Alignof', '_Atomic', '_Generic',
    '_Noreturn', '_Static_assert', '_Thread_local', 'NULL', 'true', 'false',
  ]);
  const C_TYPES = new Set([
    'void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed',
    'unsigned', 'bool', '_Bool', 'size_t', 'ssize_t', 'FILE', 'int8_t',
    'int16_t', 'int32_t', 'int64_t', 'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t',
  ]);

  const C_TOKEN_RE = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|^[ \t]*#[^\n]*|\b0[xX][0-9a-fA-F]+[uUlL]*|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?[fFlLuU]*|\b[A-Za-z_][A-Za-z0-9_]*(?=\s*\()|\b[A-Za-z_][A-Za-z0-9_]*\b/gm;

  function highlightC(code) {
    let out = '';
    let lastIndex = 0;
    C_TOKEN_RE.lastIndex = 0;
    let match;
    while ((match = C_TOKEN_RE.exec(code)) !== null) {
      if (match.index > lastIndex) {
        out += escapeHtml(code.slice(lastIndex, match.index));
      }
      const tok = match[0];
      const esc = escapeHtml(tok);
      if (tok.startsWith('//') || tok.startsWith('/*')) {
        out += `<span class="tok-comment">${esc}</span>`;
      } else if (tok.startsWith('"') || tok.startsWith("'")) {
        out += `<span class="tok-string">${esc}</span>`;
      } else if (/^\s*#/.test(tok)) {
        out += `<span class="tok-preproc">${esc}</span>`;
      } else if (/^\d/.test(tok)) {
        out += `<span class="tok-number">${esc}</span>`;
      } else if (C_KEYWORDS.has(tok)) {
        out += `<span class="tok-keyword">${esc}</span>`;
      } else if (C_TYPES.has(tok)) {
        out += `<span class="tok-type">${esc}</span>`;
      } else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(tok)) {
        // Look ahead to see if it matched as function call
        const nextChar = code[C_TOKEN_RE.lastIndex];
        const rest = code.slice(C_TOKEN_RE.lastIndex);
        if (/^\s*\(/.test(rest) && !C_KEYWORDS.has(tok)) {
          out += `<span class="tok-func">${esc}</span>`;
        } else {
          out += esc;
        }
        void nextChar;
      } else {
        out += esc;
      }
      lastIndex = C_TOKEN_RE.lastIndex;
    }
    if (lastIndex < code.length) {
      out += escapeHtml(code.slice(lastIndex));
    }
    return out + '\n';
  }

  function updateEditorVisuals() {
    const code = el.codeEditor.value;
    el.editorHighlightCode.innerHTML = highlightC(code);
    const lines = code.split('\n').length;
    let nums = '';
    for (let i = 1; i <= lines; i++) nums += i + '\n';
    el.editorGutter.textContent = nums;
    syncEditorScroll();
    updateCursorPos();
  }

  function syncEditorScroll() {
    el.editorHighlight.scrollTop = el.codeEditor.scrollTop;
    el.editorHighlight.scrollLeft = el.codeEditor.scrollLeft;
    el.editorGutter.scrollTop = el.codeEditor.scrollTop;
  }

  function updateCursorPos() {
    const pos = el.codeEditor.selectionStart || 0;
    const before = el.codeEditor.value.slice(0, pos);
    const lines = before.split('\n');
    const ln = lines.length;
    const col = lines[lines.length - 1].length + 1;
    el.cursorPos.textContent = `Ln ${ln}, Col ${col}`;
  }

  function applyFontSize() {
    state.fontSize = Math.max(11, Math.min(24, state.fontSize));
    document.documentElement.style.setProperty('--editor-font-size', state.fontSize + 'px');
    el.fontSizeLabel.textContent = state.fontSize + 'px';
    localStorage.setItem(STORAGE_KEYS.fontSize, String(state.fontSize));
  }

  // Contest & problem helpers
  function getSelectedProblem() {
    if (state.scratchpadMode) return null;
    return state.contest.problems.find((p) => p.id === state.selectedProblemId) || null;
  }

  function getProblemStatus(problemId) {
    const subs = state.submissions[problemId] || [];
    if (subs.length === 0) return { status: 'unseen', bestScore: 0, count: 0 };
    let bestScore = 0;
    let solved = false;
    for (const s of subs) {
      if (s.score > bestScore) bestScore = s.score;
      if (s.verdict === 'AC') solved = true;
    }
    return { status: solved ? 'ac' : 'attempted', bestScore, count: subs.length };
  }

  function updateScoreSummary() {
    const probs = state.contest.problems;
    let solved = 0;
    let pts = 0;
    for (const p of probs) {
      const info = getProblemStatus(p.id);
      if (info.status === 'ac') solved++;
      pts += info.bestScore;
    }
    el.solvedCount.textContent = `${solved} / ${probs.length}`;
    el.totalScore.textContent = `${pts} pts`;
  }

  function renderProblemList() {
    el.problemList.innerHTML = '';
    if (state.contest.problems.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = 'No questions yet.<br>Click <strong>+ Add Question</strong> or send them in chat!';
      el.problemList.appendChild(empty);
      return;
    }

    state.contest.problems.forEach((p, idx) => {
      const info = getProblemStatus(p.id);
      const btn = document.createElement('button');
      btn.className = 'problem-item' + (!state.scratchpadMode && p.id === state.selectedProblemId ? ' active' : '');
      const iconText = info.status === 'ac' ? '✓' : info.status === 'attempted' ? '•' : '';
      const diffClass = p.difficulty.toLowerCase();
      btn.innerHTML = `
        <span class="problem-status-icon ${info.status}">${iconText}</span>
        <div class="problem-item-body">
          <div class="problem-item-title">Q${idx + 1}. ${escapeHtml(p.title)}</div>
          <div class="problem-item-meta">
            <span class="badge badge-${diffClass}">${escapeHtml(p.difficulty)}</span>
            <span>${p.points} pts</span>
            <span>• ${(p.testCases || []).length} TC</span>
          </div>
        </div>
      `;
      btn.addEventListener('click', () => {
        state.scratchpadMode = false;
        selectProblem(p.id);
      });
      el.problemList.appendChild(btn);
    });
  }

  function renderProblemContent() {
    el.scratchpadBadge.classList.toggle('hidden', !state.scratchpadMode);
    el.problemActions.classList.toggle('hidden', state.scratchpadMode || !getSelectedProblem());
    el.submitBtn.classList.toggle('hidden', state.scratchpadMode);
    el.scratchpadBtn.classList.toggle('btn-run', state.scratchpadMode);

    if (state.scratchpadMode) {
      el.subCountBadge.textContent = '0';
      el.sampleQuickBtns.innerHTML = '';
      el.problemContent.innerHTML = `
        <div class="prob-header">
          <h1 class="prob-title">Free C Scratchpad</h1>
          <div class="prob-badges">
            <span class="badge badge-accent">No Contest Grading</span>
            <span class="badge badge-neutral">GCC • C17 • -O2 -Wall -Wextra -lm</span>
          </div>
        </div>
        <div class="prob-section">
          <h3>How to use</h3>
          <div class="prob-text">Use this scratchpad to quickly test C syntax, pointers, recursion, sorting, linked lists, or any viva snippet before your lab external.

• Press <strong>Ctrl+Enter</strong> or click <strong>▶ Run</strong> to compile &amp; run against Custom Input.
• Your scratchpad code is automatically saved in your browser.
• Click any question in the left sidebar to switch back to the contest!</div>
        </div>
      `;
      el.codeEditor.value = state.scratchpadCode;
      el.draftStatus.textContent = 'Scratchpad saved';
      updateEditorVisuals();
      return;
    }

    const p = getSelectedProblem();
    if (!p) {
      el.subCountBadge.textContent = '0';
      el.sampleQuickBtns.innerHTML = '';
      el.problemContent.innerHTML = `
        <div class="empty-state">
          Select a question from the sidebar, click <strong>+ Add Question</strong>, or switch to <strong>Scratchpad</strong> mode to run C programs.
        </div>
      `;
      return;
    }

    const diffClass = p.difficulty.toLowerCase();
    const visibleTcs = (p.testCases || []).filter((tc) => !tc.hidden);
    const hiddenCount = (p.testCases || []).length - visibleTcs.length;

    let samplesHtml = '';
    visibleTcs.forEach((tc, i) => {
      const argsBar = Array.isArray(tc.args) && tc.args.length
        ? `<div style="padding:7px 12px;border-bottom:1px solid var(--border);font-family:var(--font-mono);font-size:12px;color:#93c5fd;">CLI Args: <code>${escapeHtml(tc.args.join(' '))}</code></div>`
        : '';
      samplesHtml += `
        <div class="sample-card">
          <div class="sample-card-header">
            <span>${escapeHtml(tc.label || `Sample ${i + 1}`)}</span>
            <button class="mini-btn" data-use-sample="${i}">Use as Input</button>
          </div>
          ${argsBar}
          <div class="sample-grid">
            <div class="sample-col">
              <div class="sample-col-label">
                <span>INPUT</span>
                <button class="mini-icon-btn" data-copy-in="${i}">Copy</button>
              </div>
              <pre class="sample-pre">${escapeHtml(tc.input)}</pre>
            </div>
            <div class="sample-col">
              <div class="sample-col-label">
                <span>OUTPUT</span>
                <button class="mini-icon-btn" data-copy-out="${i}">Copy</button>
              </div>
              <pre class="sample-pre">${escapeHtml(tc.expected)}</pre>
            </div>
          </div>
        </div>
      `;
    });

    const tagsHtml = (p.tags || [])
      .map((t) => `<span class="badge badge-accent">${escapeHtml(t)}</span>`)
      .join('');

    el.problemContent.innerHTML = `
      <div class="prob-header">
        <h1 class="prob-title">${escapeHtml(p.title)}</h1>
        <div class="prob-badges">
          <span class="badge badge-${diffClass}">${escapeHtml(p.difficulty)}</span>
          <span class="badge badge-neutral">${p.points} pts</span>
          <span class="badge badge-neutral">TL: ${(p.timeLimitMs / 1000).toFixed(1)}s</span>
          <span class="badge badge-neutral">${(p.testCases || []).length} Test Cases${hiddenCount ? ` (${hiddenCount} hidden)` : ''}</span>
          ${tagsHtml}
        </div>
      </div>

      <div class="prob-section">
        <h3>Problem Statement</h3>
        <div class="prob-text">${escapeHtml(p.statement || 'No statement provided.')}</div>
      </div>

      ${p.inputFormat ? `
        <div class="prob-section">
          <h3>Input Format</h3>
          <div class="prob-text">${escapeHtml(p.inputFormat)}</div>
        </div>` : ''}

      ${p.outputFormat ? `
        <div class="prob-section">
          <h3>Output Format</h3>
          <div class="prob-text">${escapeHtml(p.outputFormat)}</div>
        </div>` : ''}

      ${p.constraints ? `
        <div class="prob-section">
          <h3>Constraints</h3>
          <div class="constraints-box">${escapeHtml(p.constraints)}</div>
        </div>` : ''}

      ${visibleTcs.length > 0 ? `
        <div class="prob-section">
          <h3>Sample Test Cases</h3>
          ${samplesHtml}
        </div>` : ''}

      ${p.hint ? `
        <details class="hint-box">
          <summary>💡 Show Hint</summary>
          <p>${escapeHtml(p.hint)}</p>
        </details>` : ''}
    `;

    // Wire sample buttons
    el.problemContent.querySelectorAll('[data-use-sample]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tc = visibleTcs[Number(btn.dataset.useSample)];
        el.customInput.value = tc.input;
        switchConsoleTab('input');
        toast(`Loaded ${tc.label || 'sample'} into Custom Input`);
      });
    });
    el.problemContent.querySelectorAll('[data-copy-in]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tc = visibleTcs[Number(btn.dataset.copyIn)];
        navigator.clipboard?.writeText(tc.input);
        toast('Input copied');
      });
    });
    el.problemContent.querySelectorAll('[data-copy-out]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tc = visibleTcs[Number(btn.dataset.copyOut)];
        navigator.clipboard?.writeText(tc.expected);
        toast('Output copied');
      });
    });

    // Console quick sample buttons
    el.sampleQuickBtns.innerHTML = '';
    visibleTcs.slice(0, 3).forEach((tc, i) => {
      const b = document.createElement('button');
      b.className = 'mini-btn ghost';
      b.textContent = tc.label || `Sample ${i + 1}`;
      b.addEventListener('click', () => {
        el.customInput.value = tc.input;
        switchConsoleTab('input');
      });
      el.sampleQuickBtns.appendChild(b);
    });

    // Load draft code
    el.codeEditor.value = state.drafts[p.id] !== undefined ? state.drafts[p.id] : p.starterCode || '';
    el.draftStatus.textContent = state.drafts[p.id] !== undefined ? 'Draft restored' : 'Starter code';
    updateEditorVisuals();
    renderSubmissions(p.id);
  }

  function renderSubmissions(problemId) {
    const subs = state.submissions[problemId] || [];
    el.subCountBadge.textContent = String(subs.length);
    if (subs.length === 0) {
      el.submissionsList.innerHTML = '<div class="empty-state">No submissions yet for this problem.</div>';
      return;
    }

    el.submissionsList.innerHTML = subs
      .slice()
      .reverse()
      .map((s, revIdx) => {
        const origIdx = subs.length - 1 - revIdx;
        const vClass = s.verdict.toLowerCase();
        const timeStr = new Date(s.timestamp).toLocaleTimeString();
        return `
          <div class="sub-card">
            <div>
              <div>
                <span class="tc-verdict-tag ${vClass}">${verdictLabel(s.verdict)}</span>
                <strong style="margin-left:6px;">${s.passedCount}/${s.totalCount} passed</strong>
                <span style="margin-left:8px;color:#94a3b8;font-size:12px;">${s.score}/${s.maxScore} pts</span>
              </div>
              <div class="sub-meta">${timeStr} • Max runtime: ${s.maxRuntimeMs} ms • Compile: ${s.compileTimeMs} ms</div>
            </div>
            <button class="mini-btn" data-restore-sub="${origIdx}">Restore Code</button>
          </div>
        `;
      })
      .join('');

    el.submissionsList.querySelectorAll('[data-restore-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = subs[Number(btn.dataset.restoreSub)];
        if (sub && sub.code) {
          el.codeEditor.value = sub.code;
          persistDraft();
          updateEditorVisuals();
          toast('Submission code restored to editor');
        }
      });
    });
  }

  function selectProblem(problemId) {
    state.selectedProblemId = problemId;
    const p = getSelectedProblem();
    if (p) {
      const firstVisible = (p.testCases || []).find((tc) => !tc.hidden);
      el.customInput.value = firstVisible ? firstVisible.input : '';
    }
    el.testResultBadge.classList.add('hidden');
    el.testResultsContent.className = 'empty-state';
    el.testResultsContent.innerHTML = 'Click <strong>✓ Submit</strong> (or press <code>Ctrl+Shift+Enter</code>) to run all visible &amp; hidden test cases.';
    renderProblemList();
    renderProblemContent();
    if (isCompactViewport()) {
      setSidebarOpen(false);
      setMobileView('problem');
    }
  }

  function persistDraft() {
    if (state.scratchpadMode) {
      state.scratchpadCode = el.codeEditor.value;
      localStorage.setItem(STORAGE_KEYS.scratchpad, state.scratchpadCode);
      el.draftStatus.textContent = 'Scratchpad saved';
      return;
    }
    const p = getSelectedProblem();
    if (!p) return;
    state.drafts[p.id] = el.codeEditor.value;
    saveJson(STORAGE_KEYS.drafts, state.drafts);
    el.draftStatus.textContent = 'Saved';
  }

  function verdictLabel(v) {
    switch (v) {
      case 'AC': return 'Accepted';
      case 'OK': return 'Executed OK';
      case 'WA': return 'Wrong Answer';
      case 'TLE': return 'Time Limit Exceeded';
      case 'RE': return 'Runtime Error';
      case 'CE': return 'Compilation Error';
      default: return v || 'Done';
    }
  }

  function verdictBannerClass(v) {
    if (v === 'AC' || v === 'OK') return 'ac';
    if (v === 'TLE') return 'tle';
    return 'wa';
  }

  function isCompactViewport() {
    return window.innerWidth <= 900;
  }

  function setMobileView(view) {
    document.body.dataset.mobileView = view;
    document.querySelectorAll('[data-mobile-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mobileView === view);
    });
  }

  function setSidebarOpen(open) {
    el.sidebar.classList.toggle('collapsed', !open);
    if (el.sidebarBackdrop) {
      el.sidebarBackdrop.classList.toggle('hidden', !(open && isCompactViewport()));
    }
  }

  // Tabs
  function switchLeftTab(tabName) {
    document.querySelectorAll('[data-left-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.leftTab === tabName);
    });
    el.descriptionTab.classList.toggle('hidden', tabName !== 'description');
    el.submissionsTab.classList.toggle('hidden', tabName !== 'submissions');
  }

  function switchConsoleTab(tabName) {
    document.querySelectorAll('[data-console-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.consoleTab === tabName);
    });
    el.consoleInputTab.classList.toggle('hidden', tabName !== 'input');
    el.consoleOutputTab.classList.toggle('hidden', tabName !== 'output');
    el.consoleTestsTab.classList.toggle('hidden', tabName !== 'tests');
  }

  // API calls
  async function checkHealth() {
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      if (data.ok && data.compiler && data.compiler !== 'Not detected') {
        el.compilerDot.className = 'compiler-dot ok';
        el.compilerStatus.textContent = data.compiler;
      } else {
        el.compilerDot.className = 'compiler-dot err';
        el.compilerStatus.textContent = 'GCC not detected';
      }
    } catch {
      el.compilerDot.className = 'compiler-dot err';
      el.compilerStatus.textContent = 'Backend offline';
    }
  }

  async function loadContest(keepSelected = true) {
    try {
      const res = await fetch('/api/contest');
      const data = await res.json();
      state.contest = data;
      el.contestTitle.textContent = data.title || 'C Lab Practice Contest';

      if (!keepSelected || !state.contest.problems.some((p) => p.id === state.selectedProblemId)) {
        state.selectedProblemId = state.contest.problems[0]?.id || null;
      }
      renderProblemList();
      renderProblemContent();
      updateScoreSummary();
    } catch (err) {
      toast('Failed to load contest: ' + err.message, 'err');
    }
  }

  function setBusy(running, mode) {
    state.busy = running;
    el.runBtn.disabled = running;
    el.submitBtn.disabled = running;
    el.runSpinner.classList.toggle('hidden', !(running && mode === 'run'));
    el.submitSpinner.classList.toggle('hidden', !(running && mode === 'submit'));
  }

  async function runCode() {
    if (state.busy) return;
    const code = el.codeEditor.value;
    if (!code.trim()) {
      toast('Write some C code first!', 'err');
      return;
    }
    const p = getSelectedProblem();
    setBusy(true, 'run');
    if (isCompactViewport()) setMobileView('console');
    switchConsoleTab('output');
    el.runOutputContent.className = 'empty-state';
    el.runOutputContent.textContent = 'Compiling with GCC and running...';

    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          stdin: el.customInput.value,
          timeoutMs: p ? p.timeLimitMs : 2000,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Run failed');

      el.runOutputContent.className = '';
      const bClass = verdictBannerClass(data.verdict);
      let html = `
        <div class="verdict-banner ${bClass}">
          <span class="verdict-title">${verdictLabel(data.verdict)}</span>
          <div class="verdict-meta">
            <span>Compile: ${data.compileTimeMs} ms</span>
            <span>Run: ${data.runtimeMs} ms</span>
            ${data.exitCode !== null && data.exitCode !== undefined ? `<span>Exit: ${data.exitCode}</span>` : ''}
          </div>
        </div>
      `;

      if (data.compileError) {
        html += `
          <div class="output-block">
            <div class="output-label">Compiler Error</div>
            <pre class="output-pre err">${escapeHtml(data.compileError)}</pre>
          </div>
        `;
      } else {
        if (data.warnings) {
          html += `
            <div class="output-block">
              <div class="output-label">Compiler Warnings</div>
              <pre class="output-pre warn">${escapeHtml(data.warnings)}</pre>
            </div>
          `;
        }
        html += `
          <div class="output-block">
            <div class="output-label">Standard Output (stdout)</div>
            <pre class="output-pre">${data.stdout ? escapeHtml(data.stdout) : '<span style="color:#64748b">(empty output)</span>'}</pre>
          </div>
        `;
        if (data.stderr) {
          html += `
            <div class="output-block">
              <div class="output-label">Standard Error (stderr)</div>
              <pre class="output-pre err">${escapeHtml(data.stderr)}</pre>
            </div>
          `;
        }
      }
      el.runOutputContent.innerHTML = html;
    } catch (err) {
      el.runOutputContent.className = '';
      el.runOutputContent.innerHTML = `<pre class="output-pre err">${escapeHtml(err.message)}</pre>`;
    } finally {
      setBusy(false);
    }
  }

  async function submitCode() {
    if (state.busy || state.scratchpadMode) return;
    const p = getSelectedProblem();
    if (!p) return;
    const code = el.codeEditor.value;
    if (!code.trim()) {
      toast('Write some C code first!', 'err');
      return;
    }

    setBusy(true, 'submit');
    if (isCompactViewport()) setMobileView('console');
    switchConsoleTab('tests');
    el.testResultsContent.className = 'empty-state';
    el.testResultsContent.textContent = `Compiling once and testing against ${(p.testCases || []).length} test cases...`;

    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problemId: p.id, code }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Submission failed');

      // Record submission locally
      if (!state.submissions[p.id]) state.submissions[p.id] = [];
      state.submissions[p.id].push({
        timestamp: Date.now(),
        verdict: data.verdict,
        passedCount: data.passedCount,
        totalCount: data.totalCount,
        score: data.score,
        maxScore: data.maxScore,
        compileTimeMs: data.compileTimeMs,
        maxRuntimeMs: data.maxRuntimeMs,
        code,
      });
      saveJson(STORAGE_KEYS.submissions, state.submissions);
      updateScoreSummary();
      renderProblemList();
      renderSubmissions(p.id);

      el.testResultBadge.classList.remove('hidden');
      el.testResultBadge.textContent = `${data.passedCount}/${data.totalCount}`;
      el.testResultBadge.style.color = data.verdict === 'AC' ? 'var(--green)' : 'var(--red)';

      el.testResultsContent.className = '';
      const bClass = verdictBannerClass(data.verdict);
      let html = `
        <div class="verdict-banner ${bClass}">
          <span class="verdict-title">${verdictLabel(data.verdict)} — ${data.passedCount}/${data.totalCount} Passed</span>
          <div class="verdict-meta">
            <span>Score: ${data.score}/${data.maxScore}</span>
            <span>Compile: ${data.compileTimeMs} ms</span>
            <span>Max Run: ${data.maxRuntimeMs} ms</span>
          </div>
        </div>
      `;

      if (data.compileError) {
        html += `
          <div class="output-block">
            <div class="output-label">Compiler Error</div>
            <pre class="output-pre err">${escapeHtml(data.compileError)}</pre>
          </div>
        `;
      } else {
        if (data.warnings) {
          html += `
            <div class="output-block">
              <div class="output-label">Compiler Warnings</div>
              <pre class="output-pre warn">${escapeHtml(data.warnings)}</pre>
            </div>
          `;
        }
        data.results.forEach((r) => {
          const rc = r.status.toLowerCase();
          const openByDefault = !r.hidden && r.status !== 'AC';
          html += `
            <div class="tc-result-card ${rc}">
              <button type="button" class="tc-result-header" data-toggle-tc="${r.index}">
                <span class="tc-result-left">
                  <span class="tc-verdict-tag ${rc}">${r.status}</span>
                  <span>${escapeHtml(r.label)}</span>
                  ${r.hidden ? '<span style="font-size:11px;color:#64748b;">🔒 Hidden</span>' : ''}
                </span>
                <span style="font-family:var(--font-mono);font-size:11.5px;color:#94a3b8;">${r.runtimeMs} ms</span>
              </button>
              <div class="tc-result-body ${openByDefault ? '' : 'hidden'}" id="tc-body-${r.index}">
                ${r.hidden
                  ? `<div style="font-size:12px;color:#94a3b8;">${r.status === 'AC' ? 'Passed hidden test case.' : 'Hidden test case details are masked to simulate exam grading.'}</div>`
                  : `<div class="tc-diff-grid">
                      <div>
                        <div class="output-label">Input</div>
                        <pre class="output-pre">${escapeHtml(r.input)}</pre>
                      </div>
                      <div>
                        <div class="output-label">Expected</div>
                        <pre class="output-pre">${escapeHtml(r.expected)}</pre>
                      </div>
                      <div>
                        <div class="output-label">Your Output</div>
                        <pre class="output-pre ${r.status !== 'AC' ? 'err' : ''}">${r.actual ? escapeHtml(r.actual) : '<span style="color:#64748b">(empty)</span>'}</pre>
                      </div>
                    </div>`
                }
                ${r.stderr ? `<div style="margin-top:8px;"><div class="output-label">Stderr</div><pre class="output-pre err">${escapeHtml(r.stderr)}</pre></div>` : ''}
              </div>
            </div>
          `;
        });
      }

      el.testResultsContent.innerHTML = html;
      el.testResultsContent.querySelectorAll('[data-toggle-tc]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const body = $('tc-body-' + btn.dataset.toggleTc);
          if (body) body.classList.toggle('hidden');
        });
      });

      if (data.verdict === 'AC') {
        toast(`Accepted! Passed all ${data.totalCount} test cases (+${data.score} pts)`, 'ok');
      } else {
        toast(`${verdictLabel(data.verdict)} (${data.passedCount}/${data.totalCount} passed)`, 'err');
      }
    } catch (err) {
      el.testResultsContent.className = '';
      el.testResultsContent.innerHTML = `<pre class="output-pre err">${escapeHtml(err.message)}</pre>`;
    } finally {
      setBusy(false);
    }
  }

  // Timer
  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return [h, m, r].map((n) => String(n).padStart(2, '0')).join(':');
  }

  function renderTimer() {
    el.timerDisplay.textContent = formatTime(state.timer.remainingSec);
    el.timerToggleBtn.textContent = state.timer.running ? 'Pause' : 'Start';
    el.timerPill.classList.toggle('warning', state.timer.remainingSec <= 900 && state.timer.remainingSec > 300);
    el.timerPill.classList.toggle('danger', state.timer.remainingSec <= 300);
  }

  function startTimerLoop() {
    clearInterval(state.timerInterval);
    if (!state.timer.running) return;
    state.timerInterval = setInterval(() => {
      if (state.timer.remainingSec > 0) {
        state.timer.remainingSec -= 1;
        renderTimer();
        saveJson(STORAGE_KEYS.timer, state.timer);
      } else {
        state.timer.running = false;
        clearInterval(state.timerInterval);
        renderTimer();
        saveJson(STORAGE_KEYS.timer, state.timer);
        toast("Time's up! Stop and review your solutions.", 'err');
      }
    }, 1000);
  }

  // Add / Edit Problem Modal
  function addTcRow(tc = { label: '', input: '', expected: '', hidden: false }) {
    const row = document.createElement('div');
    row.className = 'tc-row';
    const idx = el.tcRowsContainer.children.length + 1;
    row.innerHTML = `
      <div class="tc-row-top">
        <input type="text" class="tc-label" placeholder="Label (e.g., Sample ${idx})" value="${escapeHtml(tc.label || `Test Case ${idx}`)}" />
        <label class="tc-hidden-check">
          <input type="checkbox" class="tc-hidden" ${tc.hidden ? 'checked' : ''} />
          Hidden
        </label>
        <button type="button" class="mini-btn ghost danger-text tc-remove">Remove</button>
      </div>
      <div class="tc-row-io">
        <textarea class="tc-input mono-input" rows="2" placeholder="Input (stdin)">${escapeHtml(tc.input ?? '')}</textarea>
        <textarea class="tc-expected mono-input" rows="2" placeholder="Expected output">${escapeHtml(tc.expected ?? '')}</textarea>
      </div>
    `;
    row.querySelector('.tc-remove').addEventListener('click', () => row.remove());
    el.tcRowsContainer.appendChild(row);
  }

  function openProblemModal(problem = null) {
    state.editingProblemId = problem ? problem.id : null;
    el.problemModalTitle.textContent = problem ? 'Edit Contest Question' : 'Add Contest Question';
    el.pfTitle.value = problem ? problem.title : '';
    el.pfDifficulty.value = problem ? problem.difficulty : 'Easy';
    el.pfPoints.value = problem ? problem.points : 100;
    el.pfTimeLimit.value = problem ? problem.timeLimitMs : 2000;
    el.pfTags.value = problem ? (problem.tags || []).join(', ') : '';
    el.pfStatement.value = problem ? problem.statement : '';
    el.pfInputFormat.value = problem ? problem.inputFormat : '';
    el.pfOutputFormat.value = problem ? problem.outputFormat : '';
    el.pfConstraints.value = problem ? problem.constraints : '';
    el.pfHint.value = problem ? problem.hint : '';
    el.pfStarterCode.value = problem
      ? problem.starterCode
      : '#include <stdio.h>\n\nint main(void) {\n    // Write your solution here\n    \n    return 0;\n}\n';

    el.tcRowsContainer.innerHTML = '';
    if (problem && problem.testCases && problem.testCases.length) {
      problem.testCases.forEach((tc) => addTcRow(tc));
    } else {
      addTcRow({ label: 'Sample 1', input: '', expected: '', hidden: false });
      addTcRow({ label: 'Hidden 1', input: '', expected: '', hidden: true });
    }
    el.problemModal.classList.remove('hidden');
  }

  function closeProblemModal() {
    el.problemModal.classList.add('hidden');
  }

  // Resizers (mouse + touch for tablets)
  function setupResizers() {
    let dragV = false;
    let dragH = false;

    const getPoint = (e) => (e.touches && e.touches[0]) ? e.touches[0] : e;

    const startV = (e) => {
      e.preventDefault();
      dragV = true;
      el.resizerV.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
    };
    const startH = (e) => {
      e.preventDefault();
      dragH = true;
      el.resizerH.classList.add('dragging');
      document.body.style.cursor = 'row-resize';
    };
    const onMove = (e) => {
      if (!dragV && !dragH) return;
      const pt = getPoint(e);
      if (dragV) {
        const rect = el.splitContainer.getBoundingClientRect();
        const pct = ((pt.clientX - rect.left) / rect.width) * 100;
        const clamped = Math.max(22, Math.min(72, pct));
        el.leftPane.style.width = clamped + '%';
      } else if (dragH) {
        const rect = el.resizerH.parentElement.getBoundingClientRect();
        const height = rect.bottom - pt.clientY;
        const clamped = Math.max(110, Math.min(rect.height - 160, height));
        el.consolePane.style.height = clamped + 'px';
      }
    };
    const onEnd = () => {
      if (dragV) {
        dragV = false;
        el.resizerV.classList.remove('dragging');
        document.body.style.cursor = '';
      }
      if (dragH) {
        dragH = false;
        el.resizerH.classList.remove('dragging');
        document.body.style.cursor = '';
      }
    };

    el.resizerV.addEventListener('mousedown', startV);
    el.resizerV.addEventListener('touchstart', startV, { passive: false });
    el.resizerH.addEventListener('mousedown', startH);
    el.resizerH.addEventListener('touchstart', startH, { passive: false });
    window.addEventListener('mousemove', onMove);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchend', onEnd);
  }

  // Editor keybindings
  function setupEditor() {
    el.codeEditor.addEventListener('input', () => {
      updateEditorVisuals();
      persistDraft();
    });
    el.codeEditor.addEventListener('scroll', syncEditorScroll);
    el.codeEditor.addEventListener('click', updateCursorPos);
    el.codeEditor.addEventListener('keyup', updateCursorPos);

    el.codeEditor.addEventListener('keydown', (e) => {
      // Shortcuts: Ctrl+Enter = Run, Ctrl+Shift+Enter = Submit
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey && !state.scratchpadMode) {
          submitCode();
        } else {
          runCode();
        }
        return;
      }

      const ta = el.codeEditor;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const val = ta.value;

      if (e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey) {
          const lineStart = val.lastIndexOf('\n', start - 1) + 1;
          const prefix = val.slice(lineStart, lineStart + 4);
          if (prefix.startsWith('    ')) {
            ta.value = val.slice(0, lineStart) + val.slice(lineStart + 4);
            ta.selectionStart = Math.max(lineStart, start - 4);
            ta.selectionEnd = Math.max(lineStart, end - 4);
          }
        } else {
          ta.value = val.slice(0, start) + '    ' + val.slice(end);
          ta.selectionStart = ta.selectionEnd = start + 4;
        }
        updateEditorVisuals();
        persistDraft();
        return;
      }

      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const currentLine = val.slice(lineStart, start);
        const indent = (currentLine.match(/^[ \t]*/) || [''])[0];
        const opensBlock = currentLine.trimEnd().endsWith('{');
        const nextChar = val[end];

        if (opensBlock && nextChar === '}') {
          const insert = `\n${indent}    \n${indent}`;
          ta.value = val.slice(0, start) + insert + val.slice(end);
          ta.selectionStart = ta.selectionEnd = start + indent.length + 5;
        } else {
          const extra = opensBlock ? '    ' : '';
          const insert = `\n${indent}${extra}`;
          ta.value = val.slice(0, start) + insert + val.slice(end);
          ta.selectionStart = ta.selectionEnd = start + insert.length;
        }
        updateEditorVisuals();
        persistDraft();
        return;
      }

      const pairs = { '(': ')', '{': '}', '[': ']', '"': '"', "'": "'" };
      if (pairs[e.key] && start === end) {
        const nextChar = val[end];
        if ((e.key === '"' || e.key === "'") && nextChar === e.key) {
          e.preventDefault();
          ta.selectionStart = ta.selectionEnd = start + 1;
          return;
        }
        e.preventDefault();
        ta.value = val.slice(0, start) + e.key + pairs[e.key] + val.slice(end);
        ta.selectionStart = ta.selectionEnd = start + 1;
        updateEditorVisuals();
        persistDraft();
      }
    });
  }

  // Event wiring
  function wireEvents() {
    el.toggleSidebarBtn.addEventListener('click', () => {
      setSidebarOpen(el.sidebar.classList.contains('collapsed'));
    });
    if (el.sidebarBackdrop) {
      el.sidebarBackdrop.addEventListener('click', () => setSidebarOpen(false));
    }
    window.addEventListener('resize', () => {
      if (!isCompactViewport() && el.sidebarBackdrop) {
        el.sidebarBackdrop.classList.add('hidden');
      }
    });

    document.querySelectorAll('[data-mobile-view]').forEach((btn) => {
      btn.addEventListener('click', () => setMobileView(btn.dataset.mobileView));
    });

    if (el.symbolBar) {
      el.symbolBar.querySelectorAll('.sym-btn').forEach((btn) => {
        const insertSym = (e) => {
          e.preventDefault();
          const sym = btn.dataset.sym;
          const ta = el.codeEditor;
          const start = ta.selectionStart || 0;
          const end = ta.selectionEnd || 0;
          const val = ta.value;
          ta.value = val.slice(0, start) + sym + val.slice(end);
          ta.selectionStart = ta.selectionEnd = start + sym.length;
          ta.focus();
          updateEditorVisuals();
          persistDraft();
        };
        btn.addEventListener('pointerdown', insertSym);
      });
    }

    el.refreshContestBtn.addEventListener('click', async () => {
      await loadContest(true);
      toast('Contest reloaded from disk');
    });

    el.scratchpadBtn.addEventListener('click', () => {
      state.scratchpadMode = !state.scratchpadMode;
      renderProblemList();
      renderProblemContent();
      switchLeftTab('description');
      if (isCompactViewport()) setMobileView(state.scratchpadMode ? 'code' : 'problem');
    });

    document.querySelectorAll('[data-left-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchLeftTab(btn.dataset.leftTab));
    });
    document.querySelectorAll('[data-console-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchConsoleTab(btn.dataset.consoleTab));
    });

    el.fontDecBtn.addEventListener('click', () => { state.fontSize--; applyFontSize(); });
    el.fontIncBtn.addEventListener('click', () => { state.fontSize++; applyFontSize(); });
    el.copyCodeBtn.addEventListener('click', () => {
      navigator.clipboard?.writeText(el.codeEditor.value);
      toast('Code copied to clipboard');
    });
    el.resetCodeBtn.addEventListener('click', () => {
      if (state.scratchpadMode) {
        el.codeEditor.value = DEFAULT_SCRATCHPAD_CODE;
      } else {
        const p = getSelectedProblem();
        if (!p) return;
        if (!confirm('Reset editor to the starter template for this problem?')) return;
        el.codeEditor.value = p.starterCode || '';
      }
      persistDraft();
      updateEditorVisuals();
      toast('Reset to starter code');
    });
    el.clearInputBtn.addEventListener('click', () => { el.customInput.value = ''; });
    el.runBtn.addEventListener('click', runCode);
    el.submitBtn.addEventListener('click', submitCode);

    // Timer
    const toggleTimer = () => {
      state.timer.running = !state.timer.running;
      saveJson(STORAGE_KEYS.timer, state.timer);
      renderTimer();
      startTimerLoop();
    };
    el.timerToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleTimer();
    });
    el.timerPill.addEventListener('click', () => {
      if (isCompactViewport()) toggleTimer();
    });
    el.timerResetBtn.addEventListener('click', () => {
      const dur = (state.contest.durationMinutes || 120) * 60;
      state.timer = { remainingSec: dur, running: false, durationSec: dur };
      clearInterval(state.timerInterval);
      saveJson(STORAGE_KEYS.timer, state.timer);
      renderTimer();
    });

    // Export JSON
    el.exportBtn.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state.contest, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'contest.json';
      a.click();
      URL.revokeObjectURL(url);
      toast('Exported contest.json');
    });

    // Problem modal
    el.addProblemBtn.addEventListener('click', () => openProblemModal(null));
    el.editProblemBtn.addEventListener('click', () => {
      const p = getSelectedProblem();
      if (p) openProblemModal(p);
    });
    el.deleteProblemBtn.addEventListener('click', async () => {
      const p = getSelectedProblem();
      if (!p) return;
      if (!confirm(`Delete "${p.title}" from the contest?`)) return;
      try {
        const res = await fetch(`/api/contest/problems/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Delete failed');
        state.contest = data.contest;
        state.selectedProblemId = state.contest.problems[0]?.id || null;
        renderProblemList();
        renderProblemContent();
        updateScoreSummary();
        toast('Question deleted');
      } catch (err) {
        toast(err.message, 'err');
      }
    });

    el.closeProblemModalBtn.addEventListener('click', closeProblemModal);
    el.cancelProblemModalBtn.addEventListener('click', closeProblemModal);
    el.addTcRowBtn.addEventListener('click', () => addTcRow({ label: '', input: '', expected: '', hidden: false }));

    el.problemForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const testCases = Array.from(el.tcRowsContainer.querySelectorAll('.tc-row')).map((row, i) => ({
        label: row.querySelector('.tc-label').value.trim() || `Test Case ${i + 1}`,
        input: row.querySelector('.tc-input').value,
        expected: row.querySelector('.tc-expected').value,
        hidden: row.querySelector('.tc-hidden').checked,
      }));
      const payload = {
        title: el.pfTitle.value.trim(),
        difficulty: el.pfDifficulty.value,
        points: Number(el.pfPoints.value) || 100,
        timeLimitMs: Number(el.pfTimeLimit.value) || 2000,
        tags: el.pfTags.value.split(',').map((t) => t.trim()).filter(Boolean),
        statement: el.pfStatement.value.trim(),
        inputFormat: el.pfInputFormat.value.trim(),
        outputFormat: el.pfOutputFormat.value.trim(),
        constraints: el.pfConstraints.value.trim(),
        hint: el.pfHint.value.trim(),
        starterCode: el.pfStarterCode.value,
        testCases,
      };
      try {
        const isEdit = Boolean(state.editingProblemId);
        const url = isEdit
          ? `/api/contest/problems/${encodeURIComponent(state.editingProblemId)}`
          : '/api/contest/problems';
        const res = await fetch(url, {
          method: isEdit ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save problem');
        state.contest = data.contest;
        state.scratchpadMode = false;
        state.selectedProblemId = data.problem.id;
        closeProblemModal();
        renderProblemList();
        renderProblemContent();
        updateScoreSummary();
        toast(isEdit ? 'Question updated!' : 'Question added to contest!');
      } catch (err) {
        toast(err.message, 'err');
      }
    });

    // Settings modal
    el.settingsBtn.addEventListener('click', () => {
      el.sfTitle.value = state.contest.title || '';
      el.sfSubtitle.value = state.contest.subtitle || '';
      el.sfDuration.value = state.contest.durationMinutes || 120;
      el.settingsModal.classList.remove('hidden');
    });
    el.closeSettingsModalBtn.addEventListener('click', () => el.settingsModal.classList.add('hidden'));
    el.cancelSettingsModalBtn.addEventListener('click', () => el.settingsModal.classList.add('hidden'));
    el.settingsForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await fetch('/api/contest/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: el.sfTitle.value.trim(),
            subtitle: el.sfSubtitle.value.trim(),
            durationMinutes: Number(el.sfDuration.value) || 120,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Save failed');
        state.contest = data;
        el.contestTitle.textContent = data.title;
        if (!state.timer.running) {
          const dur = (data.durationMinutes || 120) * 60;
          state.timer = { remainingSec: dur, running: false, durationSec: dur };
          saveJson(STORAGE_KEYS.timer, state.timer);
          renderTimer();
        }
        el.settingsModal.classList.add('hidden');
        toast('Contest settings updated');
      } catch (err) {
        toast(err.message, 'err');
      }
    });
    el.resetProgressBtn.addEventListener('click', () => {
      if (!confirm('Clear all saved drafts and local submission history?')) return;
      state.drafts = {};
      state.submissions = {};
      saveJson(STORAGE_KEYS.drafts, {});
      saveJson(STORAGE_KEYS.submissions, {});
      updateScoreSummary();
      renderProblemList();
      renderProblemContent();
      el.settingsModal.classList.add('hidden');
      toast('Local progress cleared');
    });
  }

  // Init
  setMobileView('problem');
  if (isCompactViewport()) setSidebarOpen(false);
  applyFontSize();
  setupEditor();
  setupResizers();
  wireEvents();
  renderTimer();
  startTimerLoop();
  checkHealth();
  loadContest(false);
})();
