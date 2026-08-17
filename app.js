// Initialize PDF.js
const pdfjsLib = window['pdfjs-dist/build/pdf'];
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.worker.min.js';

// Default pre-loaded Q&A Database for out-of-the-box offline usability
const DEFAULT_QA_DATABASE = [
  ...(typeof TECHNICAL_QUESTIONS !== 'undefined' ? TECHNICAL_QUESTIONS : []),
  ...(typeof SALES_QUESTIONS !== 'undefined' ? SALES_QUESTIONS : [])
];

// Application State
const state = {
  resumeText: localStorage.getItem('copilot_custom_qa') || '',
  track: localStorage.getItem('copilot_track') || 'Technical',
  language: localStorage.getItem('copilot_language') || 'en-IN',
  isListening: false,
  isProcessing: false,
  recognitionActive: false,
  history: [],
  currentFileName: localStorage.getItem('copilot_file_name') || '',
  accumulatedTranscript: '',
  qaDatabase: [],
  voiceReadoutEnabled: localStorage.getItem('copilot_voice_readout') === 'true'
};

// Speech Recognition Instance
let recognition = null;
let speechRestartTimeout = null;
let questionDebounceTimeout = null;
let autoClearTimeout = null;

// DOM Elements
const elements = {
  roleSelector: document.getElementById('roleSelector'),
  accentSelector: document.getElementById('accentSelector'),
  dropZone: document.getElementById('dropZone'),
  fileInput: document.getElementById('fileInput'),
  fileName: document.getElementById('fileName'),
  resumeText: document.getElementById('resumeText'),
  btnSaveConfig: document.getElementById('btnSaveConfig'),
  btnClearConfig: document.getElementById('btnClearConfig'),
  dbStatus: document.getElementById('dbStatus'),
  
  setupCard: document.getElementById('setupCard'),
  dashboardCard: document.getElementById('dashboardCard'),
  headerStatus: document.getElementById('headerStatus'),
  currentModeLabel: document.getElementById('currentModeLabel'),
  
  listeningStatusText: document.getElementById('listeningStatusText'),
  statusPulse: document.getElementById('statusPulse'),
  waveform: document.getElementById('waveform'),
  
  speechTranscript: document.getElementById('speechTranscript'),
  transcriptPlaceholder: document.getElementById('transcriptPlaceholder'),
  transcriptCard: document.getElementById('transcriptCard'),
  
  answerPanel: document.getElementById('answerPanel'),
  answerPlaceholder: document.getElementById('answerPlaceholder'),
  answerContent: document.getElementById('answerContent'),
  
  btnMic: document.getElementById('btnMic'),
  micBtnText: document.getElementById('micBtnText'),
  micIcon: document.getElementById('micIcon'),
  btnEditConfig: document.getElementById('btnEditConfig'),
  
  historyList: document.getElementById('historyList'),
  historyPlaceholder: document.getElementById('historyPlaceholder'),
  btnClearHistory: document.getElementById('btnClearHistory'),

  // Drawer overlay items
  btnToggleHistory: document.getElementById('btnToggleHistory'),
  btnCloseHistory: document.getElementById('btnCloseHistory'),
  drawerOverlay: document.getElementById('drawerOverlay'),

  // Suggestions panel & TTS elements
  searchQA: document.getElementById('searchQA'),
  qaSuggestionsList: document.getElementById('qaSuggestionsList'),
  btnVoiceReadout: document.getElementById('btnVoiceReadout')
};

// Initialize Application UI from Saved State
document.addEventListener('DOMContentLoaded', () => {
  // Set up saved role selector track
  document.querySelectorAll('.role-option').forEach(opt => {
    if (opt.getAttribute('data-role') === state.track) {
      opt.classList.add('selected');
    } else {
      opt.classList.remove('selected');
    }
  });

  // Load custom Q&A text from localStorage if available, else load default track questions
  const savedCustomQA = localStorage.getItem('copilot_custom_qa') || '';
  if (savedCustomQA) {
    elements.resumeText.value = savedCustomQA;
    const parsedPairs = parseQA(savedCustomQA);
    if (parsedPairs.length > 0) {
      state.qaDatabase = parsedPairs;
      updateDatabaseStatus(`Custom: ${parsedPairs.length} Q&As loaded`);
    } else {
      loadDefaultQA();
      updateDatabaseStatus(`Resume: ${state.qaDatabase.length} personalized Q&As loaded`);
    }
  } else {
    loadDefaultQA();
  }

  // Populate dynamic suggestions list
  renderQASuggestions();

  // Set Voice Accent state
  if (elements.accentSelector) {
    elements.accentSelector.value = state.language;
  }

  // Set Voice Readout button state
  if (state.voiceReadoutEnabled && elements.btnVoiceReadout) {
    elements.btnVoiceReadout.classList.add('active-audio');
  }

  if (state.currentFileName) {
    elements.fileName.textContent = `Active file: ${state.currentFileName}`;
  }

  // Go to Dashboard immediately if initialized
  if (state.qaDatabase.length > 0) {
    showDashboard();
  }

  // Mobile/Touch Adjustments
  const isTouchDevice = ('ontouchstart' in window) || window.matchMedia("(max-width: 1024px)").matches;
  if (isTouchDevice) {
    // Enable :active styling on iOS Safari
    document.body.addEventListener('touchstart', () => {}, { passive: true });

    // Update drop-zone prompt to be touch friendly
    const pTag = elements.dropZone.querySelector('p');
    if (pTag) {
      pTag.innerHTML = `Tap here to <strong>browse files</strong>`;
    }
  }

  // Handle visibility change to automatically restart listening mode if page was suspended
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.isListening && !state.recognitionActive) {
      console.log("Tab became visible. Re-triggering SpeechRecognition...");
      try {
        if (recognition) {
          recognition.start();
        }
      } catch (err) {
        console.error("Failed to restart recognition on visible: ", err);
      }
    }
  });

  setupEventListeners();
  renderHistory();
});

// Setup Events
function setupEventListeners() {
  // Role Selector Click
  elements.roleSelector.addEventListener('click', (e) => {
    const option = e.target.closest('.role-option');
    if (!option) return;
    
    document.querySelectorAll('.role-option').forEach(opt => opt.classList.remove('selected'));
    option.classList.add('selected');
    state.track = option.getAttribute('data-role');
    localStorage.setItem('copilot_track', state.track);
    
    // Check if we need to fall back to the default track database
    const currentCustomText = elements.resumeText.value.trim();
    const parsedPairs = parseQA(currentCustomText);
    
    if (parsedPairs.length === 0) {
      loadDefaultQA();
      updateDatabaseStatus(`Resume: ${state.qaDatabase.length} personalized Q&As loaded`);
    } else {
      state.qaDatabase = parsedPairs;
      updateDatabaseStatus(`Custom: ${parsedPairs.length} Q&As loaded`);
    }
    
    renderQASuggestions();
    elements.currentModeLabel.textContent = state.track;
  });

  // Save Configuration Click
  elements.btnSaveConfig.addEventListener('click', saveConfiguration);

  // Clear Configuration Click (Wipes custom data/files and reverts to defaults)
  if (elements.btnClearConfig) {
    elements.btnClearConfig.addEventListener('click', () => {
      elements.resumeText.value = '';
      elements.fileName.textContent = '';
      state.resumeText = '';
      state.currentFileName = '';
      
      localStorage.removeItem('copilot_custom_qa');
      localStorage.removeItem('copilot_file_name');
      
      loadDefaultQA();
      renderQASuggestions();
      
      alert("Custom resume data and file uploads have been cleared. Reverted to default preloaded interview database!");
    });
  }

  // Reconfigure button
  elements.btnEditConfig.addEventListener('click', showSetup);

  // File Drag & Drop
  elements.dropZone.addEventListener('click', () => elements.fileInput.click());
  elements.fileInput.addEventListener('change', handleFileSelect);
  
  elements.dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    elements.dropZone.classList.add('dragover');
  });

  elements.dropZone.addEventListener('dragleave', () => {
    elements.dropZone.classList.remove('dragover');
  });

  elements.dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    elements.dropZone.classList.remove('dragover');
    if (e.dataTransfer.files.length > 0) {
      processUploadedFile(e.dataTransfer.files[0]);
    }
  });

  // Microphone toggle button
  elements.btnMic.addEventListener('click', toggleListening);

  // Clear History
  elements.btnClearHistory.addEventListener('click', clearHistory);

  // Voice Readout toggle button
  if (elements.btnVoiceReadout) {
    elements.btnVoiceReadout.addEventListener('click', () => {
      state.voiceReadoutEnabled = !state.voiceReadoutEnabled;
      localStorage.setItem('copilot_voice_readout', state.voiceReadoutEnabled);
      if (state.voiceReadoutEnabled) {
        elements.btnVoiceReadout.classList.add('active-audio');
      } else {
        elements.btnVoiceReadout.classList.remove('active-audio');
        window.speechSynthesis.cancel(); // Stop talking instantly
      }
    });
  }

  // Suggestions search input
  if (elements.searchQA) {
    elements.searchQA.addEventListener('input', (e) => {
      renderQASuggestions(e.target.value);
    });
  }

  // Accent Selector Change
  if (elements.accentSelector) {
    elements.accentSelector.addEventListener('change', (e) => {
      state.language = e.target.value;
      localStorage.setItem('copilot_language', state.language);
      
      if (recognition) {
        recognition.lang = state.language;
        // Hot-reload speech recognition if currently listening
        if (state.isListening) {
          stopListening();
          setTimeout(startListening, 200);
        }
      }
    });
  }

  // Drawer Toggle buttons
  if (elements.btnToggleHistory) {
    elements.btnToggleHistory.addEventListener('click', toggleHistoryDrawer);
  }
  if (elements.btnCloseHistory) {
    elements.btnCloseHistory.addEventListener('click', closeHistoryDrawer);
  }
  if (elements.drawerOverlay) {
    elements.drawerOverlay.addEventListener('click', (e) => {
      if (e.target === elements.drawerOverlay) {
        closeHistoryDrawer();
      }
    });
  }
}

// File Parsing Support (PDF and Text)
function handleFileSelect(e) {
  if (e.target.files.length > 0) {
    processUploadedFile(e.target.files[0]);
  }
}

async function processUploadedFile(file) {
  elements.fileName.textContent = `Parsing ${file.name}...`;
  state.currentFileName = file.name;
  
  try {
    let fullText = "";
    if (file.type === 'application/pdf' || file.name.endsWith('.pdf')) {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        const pageText = textContent.items.map(item => item.str).join(" ");
        fullText += pageText + "\n";
      }
    } else {
      // Text file
      fullText = await file.text();
    }

    const cleanedText = fullText.trim();
    elements.resumeText.value = cleanedText;
    elements.fileName.textContent = `Loaded: ${file.name}`;
    
    // Parse Q&A immediately
    const parsedPairs = parseQA(cleanedText);
    if (parsedPairs.length > 0) {
      state.qaDatabase = parsedPairs;
      updateDatabaseStatus(`Custom: ${parsedPairs.length} Q&As loaded`);
    } else {
      loadDefaultQA();
      updateDatabaseStatus(`Resume: ${state.qaDatabase.length} personalized Q&As loaded`);
    }
    renderQASuggestions();
  } catch (error) {
    console.error("File parsing error: ", error);
    elements.fileName.textContent = `Error parsing file. Please copy-paste instead.`;
    state.currentFileName = '';
  }
}

// Config view visibility
function showDashboard() {
  elements.setupCard.classList.add('hidden');
  elements.dashboardCard.classList.remove('hidden');
  elements.headerStatus.classList.remove('hidden');
  elements.currentModeLabel.textContent = state.track;
}

function showSetup() {
  if (state.isListening) {
    stopListening();
  }
  elements.setupCard.classList.remove('hidden');
  elements.dashboardCard.classList.add('hidden');
  elements.headerStatus.classList.add('hidden');
}

// Drawer visibility operations
function toggleHistoryDrawer() {
  if (elements.drawerOverlay && elements.drawerOverlay.classList.contains('active')) {
    closeHistoryDrawer();
  } else {
    openHistoryDrawer();
  }
}

// Open / Close Drawer
function openHistoryDrawer() {
  if (elements.drawerOverlay) {
    elements.drawerOverlay.classList.add('active');
  }
}

function closeHistoryDrawer() {
  if (elements.drawerOverlay) {
    elements.drawerOverlay.classList.remove('active');
  }
}

// Saving Q&A database configuration
function saveConfiguration() {
  const qaText = elements.resumeText.value.trim();
  
  if (!qaText) {
    alert("Please supply or paste your Questions & Answers text list.");
    return;
  }

  state.resumeText = qaText;
  const parsedPairs = parseQA(qaText);
  if (parsedPairs.length > 0) {
    state.qaDatabase = parsedPairs;
    updateDatabaseStatus(`Custom: ${parsedPairs.length} Q&As loaded`);
  } else {
    loadDefaultQA();
    updateDatabaseStatus(`Resume: ${state.qaDatabase.length} personalized Q&As loaded`);
  }
  renderQASuggestions();
  
  localStorage.setItem('copilot_custom_qa', qaText);
  localStorage.setItem('copilot_track', state.track);
  localStorage.setItem('copilot_file_name', state.currentFileName);

  showDashboard();
}

// Speech Recognition logic
function initSpeechRecognition() {
  if (recognition) return;

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    alert("Web Speech API is not supported in this browser. Please run in Google Chrome, Safari, or Microsoft Edge.");
    return;
  }

  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = state.language;

  recognition.onstart = () => {
    console.log("Speech recognition started.");
    state.recognitionActive = true;
    updateListeningUI(true);
  };

  recognition.onresult = (event) => {
    if (state.isProcessing) {
      return;
    }

    let interimTranscript = '';
    let newFinalTranscript = '';

    for (let i = event.resultIndex; i < event.results.length; ++i) {
      if (event.results[i].isFinal) {
        newFinalTranscript += event.results[i][0].transcript;
      } else {
        interimTranscript += event.results[i][0].transcript;
      }
    }

    // Accumulate the final transcripts
    if (newFinalTranscript) {
      state.accumulatedTranscript = (state.accumulatedTranscript || '') + (state.accumulatedTranscript ? ' ' : '') + newFinalTranscript.trim();
    }

    // Display current transcription progress in the UI
    const currentDisplay = ((state.accumulatedTranscript || '') + ' ' + interimTranscript).trim();
    if (currentDisplay) {
      showTranscript(currentDisplay, true);
    }

    // Reset debounce timeout
    if (questionDebounceTimeout) {
      clearTimeout(questionDebounceTimeout);
    }

    // If we have some spoken text, wait 1.5 seconds of silence before resolving locally
    if ((state.accumulatedTranscript && state.accumulatedTranscript.trim()) || interimTranscript.trim()) {
      questionDebounceTimeout = setTimeout(() => {
        const finalQuestion = (state.accumulatedTranscript || interimTranscript).trim();
        if (finalQuestion && !state.isProcessing) {
          state.accumulatedTranscript = ''; // Reset
          showTranscript(finalQuestion, false); // Finalized
          processQuestion(finalQuestion);
        }
      }, 1500);
    }
  };

  recognition.onerror = (event) => {
    console.error("Speech Recognition Error:", event.error);
    if (event.error === 'not-allowed') {
      alert("Microphone permission denied. Please grant access to use Copilot.");
      stopListening();
    }
  };

  recognition.onend = () => {
    console.log("Speech recognition ended.");
    state.recognitionActive = false;
    // Continuous restart loop if listening mode is active
    if (state.isListening) {
      speechRestartTimeout = setTimeout(() => {
        if (state.isListening && !state.recognitionActive) {
          try {
            recognition.start();
          } catch(e) {
            console.error("Failed to auto-restart recognition: ", e);
          }
        }
      }, 100);
    } else {
      updateListeningUI(false);
    }
  };
}

function toggleListening() {
  if (state.isListening) {
    stopListening();
  } else {
    startListening();
  }
}

function startListening() {
  initSpeechRecognition();
  if (!recognition) return;

  state.isListening = true;
  state.accumulatedTranscript = '';
  if (questionDebounceTimeout) {
    clearTimeout(questionDebounceTimeout);
  }
  try {
    recognition.start();
  } catch (err) {
    console.log("Recognition already running or starting: ", err);
  }
}

function stopListening() {
  state.isListening = false;
  state.accumulatedTranscript = '';
  if (questionDebounceTimeout) {
    clearTimeout(questionDebounceTimeout);
  }
  if (speechRestartTimeout) {
    clearTimeout(speechRestartTimeout);
  }
  if (recognition) {
    try {
      recognition.stop();
    } catch(err) {
      console.log("Error stopping recognition: ", err);
    }
  }
  updateListeningUI(false);
}

function updateListeningUI(active) {
  if (active) {
    elements.btnMic.classList.add('listening');
    elements.micBtnText.textContent = "Stop Listening";
    elements.statusPulse.classList.add('active');
    elements.statusPulse.classList.remove('processing');
    elements.listeningStatusText.textContent = "Listening continuously...";
    elements.waveform.classList.add('active');
  } else {
    elements.btnMic.classList.remove('listening');
    elements.micBtnText.textContent = "Start Listening Mode";
    elements.statusPulse.classList.remove('active');
    elements.statusPulse.classList.remove('processing');
    elements.listeningStatusText.textContent = "Ready";
    elements.waveform.classList.remove('active');
  }
}

function showTranscript(text, isInterim) {
  elements.transcriptPlaceholder.classList.add('hidden');
  elements.speechTranscript.classList.remove('hidden');
  elements.speechTranscript.textContent = text;
  elements.speechTranscript.style.opacity = isInterim ? '0.6' : '1.0';
  elements.transcriptCard.scrollTop = elements.transcriptCard.scrollHeight;
}

// Local NLP matching logic (0ms response time)
// Local NLP matching logic (0ms response time)
async function processQuestion(question) {
  if (state.isProcessing || !question.trim()) return;

  // Set processing flags
  state.isProcessing = true;
  
  // Visual indicators
  elements.statusPulse.classList.remove('active');
  elements.statusPulse.classList.add('processing');
  elements.listeningStatusText.textContent = "Analyzing query...";
  elements.waveform.classList.remove('active');
  
  elements.answerPanel.classList.add('processing');
  elements.answerPanel.classList.remove('active-glow');
  elements.answerPlaceholder.classList.add('hidden');
  elements.answerContent.classList.remove('hidden');
  
  // Render typing loading dots
  elements.answerContent.innerHTML = `
    <div class="typing-loader">
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
    </div>
  `;

  // Brief artificial delay of 400ms to allow visual transition of "Analyzing query"
  setTimeout(() => {
    try {
      const matchResult = findBestMatchingQA(question, state.qaDatabase);
      
      let answerText = "";
      let relatedHtml = "";

      if (matchResult) {
        const bestMatch = matchResult.best;
        if (bestMatch.score >= 0.20) {
          answerText = bestMatch.pair.answer;
        } else {
          // Low confidence fallback showing closest match
          answerText = `[Low Confidence Match (Score: ${Math.round(bestMatch.score * 100)}%)]\n\nQuestion: ${bestMatch.pair.question}\nAnswer: ${bestMatch.pair.answer}`;
        }
        
        // Render related matches if they exist to handle ambiguous queries like "difference"
        if (matchResult.related.length > 0) {
          relatedHtml = `
            <div class="related-queries-container" style="margin-top: 1.5rem; border-top: 1px solid var(--panel-border); padding-top: 1rem; width: 100%;">
              <div style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 0.65rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; text-align: left;">Multiple matches found. Did you mean?</div>
              <div style="display: flex; flex-direction: column; gap: 0.5rem; width: 100%;">
                ${matchResult.related.map(r => `
                  <div class="related-query-item" data-question="${escapeHtml(r.pair.question)}" style="background: rgba(15, 23, 42, 0.4); border: 1px solid var(--panel-border); padding: 0.55rem 0.75rem; border-radius: 6px; font-size: 0.8rem; color: var(--text-secondary); cursor: pointer; transition: all 0.2s ease; text-align: left;">
                    ${escapeHtml(r.pair.question)} <span style="color: var(--accent-color); font-size: 0.75rem; margin-left: 0.25rem;">(Match: ${Math.round(r.score * 100)}%)</span>
                  </div>
                `).join('')}
              </div>
            </div>
          `;
        }

        // Read the matched answer out loud if TTS is enabled
        speakTextIfEnabled(bestMatch.pair.answer);
      } else {
        answerText = "No matching question found in your local Q&A database. Please check your uploaded document or try rephrasing.";
      }

      // Display response
      elements.answerContent.innerHTML = `
        <div style="white-space: pre-wrap; line-height: 1.5; font-size: 1.05rem; text-align: left;">${escapeHtml(answerText)}</div>
      `;

      // Append related queries if any
      if (relatedHtml) {
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = relatedHtml;
        elements.answerContent.appendChild(tempDiv);
        
        // Add click listeners to related query items
        tempDiv.querySelectorAll('.related-query-item').forEach(el => {
          el.addEventListener('click', () => {
            const chosenQ = el.getAttribute('data-question');
            showTranscript(`[Related Select] ${chosenQ}`, false);
            processQuestion(chosenQ);
          });
        });
      }

      elements.answerPanel.classList.remove('processing');
      elements.answerPanel.classList.add('active-glow');

      // Add to history
      saveSessionHistory(question, answerText);

      // Auto-clear screen after 15 seconds of inactivity
      startAutoClearTimer();
    } catch (error) {
      console.error("Local matching failed: ", error);
      elements.answerContent.innerHTML = `<span class="text-error">Matching Error: ${error.message}</span>`;
      elements.answerPanel.classList.remove('processing');
    } finally {
      state.isProcessing = false;
      updateListeningUI(state.isListening);
    }
  }, 400);
}

// Q&A Database Helpers
function loadDefaultQA() {
  const currentTrack = state.track; // 'Technical' or 'HR/Sales'
  state.qaDatabase = DEFAULT_QA_DATABASE.filter(item => item.track === currentTrack);
  updateDatabaseStatus();
}

function updateDatabaseStatus(customStatus = '') {
  if (elements.dbStatus) {
    const count = state.qaDatabase.length;
    if (customStatus) {
      elements.dbStatus.textContent = customStatus;
      elements.dbStatus.classList.remove('empty');
    } else if (count === 0) {
      elements.dbStatus.textContent = "Database: 0 questions loaded";
      elements.dbStatus.classList.add('empty');
    } else {
      elements.dbStatus.textContent = `Database: ${count} Q&As loaded`;
      elements.dbStatus.classList.remove('empty');
    }
  }
}

// Stateful Q&A line-by-line document parser
function parseQA(text) {
  const lines = text.split('\n');
  const qaPairs = [];
  let currentQ = '';
  let currentA = '';
  let inAnswer = false;

  for (let line of lines) {
    line = line.trim();
    if (!line) continue;

    // Detect a question line: starts with Q:/Q./Question:, starts with number followed by question keywords, or ends in a question mark
    const isQuestionLine = 
      /^(q|question|ques)\s*[:.]/i.test(line) ||
      /^\d+[\s.)-]+\s*(what|why|how|explain|describe|define|is|can|could|would|should|tell)/i.test(line) ||
      (line.endsWith('?') && line.split(' ').length > 3);

    // Detect an answer line
    const isAnswerLine = /^(a|answer|ans)\s*[:.]/i.test(line);

    if (isQuestionLine) {
      // Save the previous Q&A pair before starting new
      if (currentQ.trim() && currentA.trim()) {
        qaPairs.push({
          question: cleanIndicator(currentQ),
          answer: cleanIndicator(currentA)
        });
      }
      currentQ = line;
      currentA = '';
      inAnswer = false;
    } else if (isAnswerLine) {
      currentA = line;
      inAnswer = true;
    } else {
      if (inAnswer) {
        currentA += '\n' + line;
      } else {
        if (currentQ) {
          currentQ += ' ' + line;
        } else {
          // If text appears before any question, treat it as the first answer if it spans lines
        }
      }
    }
  }

  // Push the final pair
  if (currentQ.trim() && currentA.trim()) {
    qaPairs.push({
      question: cleanIndicator(currentQ),
      answer: cleanIndicator(currentA)
    });
  }

  return qaPairs;
}

function cleanIndicator(text) {
  return text
    .replace(/^(q|question|ques|a|answer|ans)\s*[:.-]\s*/i, "")
    .replace(/^\d+[\s.)-]+\s*/, "")
    .trim();
}

// Local keyword matching NLP heuristic with Levenshtein fuzzy string distance checks
function findBestMatchingQA(spokenText, qaPairs) {
  if (!qaPairs || qaPairs.length === 0) return null;

  const spokenTokens = tokenizeAndClean(spokenText);
  if (spokenTokens.length === 0) return null;

  const scoredPairs = [];

  for (const pair of qaPairs) {
    const questionTokens = tokenizeAndClean(pair.question);
    
    // Evaluate word overlap, substring matches, and Levenshtein fuzzy token distance
    let intersectionCount = 0;
    for (const sWord of spokenTokens) {
      for (const qWord of questionTokens) {
        const fuzzySim = calculateFuzzySimilarity(sWord, qWord);
        if (sWord === qWord || sWord.includes(qWord) || qWord.includes(sWord) || fuzzySim >= 0.75) {
          intersectionCount++;
          break;
        }
      }
    }

    const score = intersectionCount / Math.max(1, questionTokens.length);
    const queryScore = intersectionCount / spokenTokens.length;
    const combinedScore = (score + queryScore) / 2;

    if (combinedScore >= 0.15) {
      scoredPairs.push({ pair, score: combinedScore });
    }
  }

  if (scoredPairs.length === 0) return null;

  // Sort descending by score
  scoredPairs.sort((a, b) => b.score - a.score);

  return {
    best: scoredPairs[0],
    related: scoredPairs.slice(1, 4) // next 3 matches
  };
}

function tokenizeAndClean(text) {
  const stopWords = new Set([
    'what', 'is', 'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'else', 
    'to', 'for', 'in', 'on', 'at', 'by', 'of', 'with', 'about', 'tell', 'me', 
    'something', 'you', 'your', 'i', 'my', 'how', 'do', 'does', 'can', 'could',
    'would', 'should', 'explain', 'describe', 'define', 'sales', 'technical',
    'question', 'questions', 'answer', 'answers', 'interview', 'interviews'
  ]);
  
  return text.toLowerCase()
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, "")
    .split(/\s+/)
    .filter(word => word.length > 1 && !stopWords.has(word));
}

// Levenshtein distance fuzzy algorithms
function levenshteinDistance(str1, str2) {
  const track = Array(str2.length + 1).fill(null).map(() => Array(str1.length + 1).fill(null));
  for (let i = 0; i <= str1.length; i += 1) track[0][i] = i;
  for (let j = 0; j <= str2.length; j += 1) track[j][0] = j;
  for (let j = 1; j <= str2.length; j += 1) {
    for (let i = 1; i <= str1.length; i += 1) {
      const indicator = str1[i - 1] === str2[j - 1] ? 0 : 1;
      track[j][i] = Math.min(
        track[j][i - 1] + 1, // deletion
        track[j - 1][i] + 1, // insertion
        track[j - 1][i - 1] + indicator // substitution
      );
    }
  }
  return track[str2.length][str1.length];
}

function calculateFuzzySimilarity(word1, word2) {
  const maxLen = Math.max(word1.length, word2.length);
  if (maxLen === 0) return 1.0;
  const distance = levenshteinDistance(word1, word2);
  return 1.0 - (distance / maxLen);
}

// Dynamic Suggestions UI list
function renderQASuggestions(filterText = '') {
  if (!elements.qaSuggestionsList) return;
  elements.qaSuggestionsList.innerHTML = '';
  
  const query = filterText.toLowerCase().trim();
  const filtered = state.qaDatabase.filter(item => 
    item.question.toLowerCase().includes(query) || 
    item.answer.toLowerCase().includes(query)
  );

  if (filtered.length === 0) {
    elements.qaSuggestionsList.innerHTML = `<div class="guide-text" style="font-style: italic; text-align: center; padding: 1rem;">No questions found.</div>`;
    return;
  }

  filtered.forEach(item => {
    const button = document.createElement('div');
    button.className = 'qa-suggestion-item';
    button.textContent = item.question;
    button.title = "Click to view answer instantly";
    
    button.addEventListener('click', () => {
      elements.transcriptPlaceholder.classList.add('hidden');
      elements.speechTranscript.classList.remove('hidden');
      elements.speechTranscript.textContent = `[Manual Select] ${item.question}`;
      elements.speechTranscript.style.opacity = '1.0';
      
      elements.answerPlaceholder.classList.add('hidden');
      elements.answerContent.classList.remove('hidden');
      elements.answerContent.textContent = item.answer;
      elements.answerPanel.classList.add('active-glow');
      
      speakTextIfEnabled(item.answer);
      
      saveSessionHistory(`(Clicked) ${item.question}`, item.answer);
      closeHistoryDrawer();
    });
    
    elements.qaSuggestionsList.appendChild(button);
  });
}

// TTS SpeechSynthesis helper
function speakTextIfEnabled(text) {
  if (!state.voiceReadoutEnabled) return;
  
  window.speechSynthesis.cancel(); // Cancel any active audio
  
  // Strip low-confidence meta block
  const cleanText = text.replace(/\[.*?\]/g, "").trim();
  
  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.lang = 'en-US';
  
  const voices = window.speechSynthesis.getVoices();
  const targetVoice = voices.find(v => v.lang.startsWith('en') && v.name.includes('Google')) || 
                      voices.find(v => v.lang.startsWith('en')) || 
                      voices[0];
  if (targetVoice) {
    utterance.voice = targetVoice;
  }
  
  utterance.rate = 1.05; // natural swift flow
  window.speechSynthesis.speak(utterance);
}

// Active screen display auto-clear timer
function startAutoClearTimer() {
  if (autoClearTimeout) {
    clearTimeout(autoClearTimeout);
  }
  
  // Set opacity transition styles in JS dynamically
  elements.speechTranscript.style.transition = 'opacity 1s ease';
  elements.answerContent.style.transition = 'opacity 1s ease';
  
  // Reset active opacity before counting down
  elements.speechTranscript.style.opacity = '1.0';
  elements.answerContent.style.opacity = '1.0';

  autoClearTimeout = setTimeout(() => {
    // Phase 1: Fade out elements visually
    elements.speechTranscript.style.opacity = '0';
    elements.answerContent.style.opacity = '0';
    elements.answerPanel.classList.remove('active-glow');

    // Phase 2: Clear content strings and re-enable placeholders
    setTimeout(() => {
      elements.speechTranscript.classList.add('hidden');
      elements.speechTranscript.textContent = '';
      elements.transcriptPlaceholder.classList.remove('hidden');

      elements.answerContent.classList.add('hidden');
      elements.answerContent.textContent = '';
      elements.answerPlaceholder.classList.remove('hidden');
      
      // Reset opacity styles for future transactions
      elements.speechTranscript.style.opacity = '1.0';
      elements.answerContent.style.opacity = '1.0';
    }, 1000);
  }, 15000); // 15 seconds visibility limit
}

// History panel rendering
// History lists (Transient in-memory feed with auto-expiry)
function saveSessionHistory(question, answer) {
  const itemId = 'hist-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
  const item = { id: itemId, question, answer, timestamp: new Date().toLocaleTimeString() };
  state.history.unshift(item);
  
  if (state.history.length > 50) {
    state.history.pop();
  }
  
  renderHistory();

  // Auto-remove this specific item from the history panel after 30 seconds
  setTimeout(() => {
    const itemEl = document.getElementById(itemId);
    if (itemEl) {
      itemEl.style.transition = 'all 0.5s ease';
      itemEl.style.opacity = '0';
      itemEl.style.maxHeight = '0px';
      itemEl.style.padding = '0px';
      itemEl.style.margin = '0px';
      itemEl.style.border = 'none';
    }
    
    setTimeout(() => {
      state.history = state.history.filter(h => h.id !== itemId);
      renderHistory();
    }, 500);
  }, 30000); // 30 seconds lifetime in sidebar
}

function renderHistory() {
  if (state.history.length === 0) {
    elements.historyPlaceholder.classList.remove('hidden');
    elements.historyList.querySelectorAll('.history-item').forEach(el => el.remove());
    return;
  }

  elements.historyPlaceholder.classList.add('hidden');
  elements.historyList.querySelectorAll('.history-item').forEach(el => el.remove());

  state.history.forEach((item) => {
    const div = document.createElement('div');
    div.className = 'history-item';
    div.id = item.id;
    div.style.overflow = 'hidden';
    div.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <span class="badge-role">${item.timestamp}</span>
      </div>
      <div class="history-q"><strong>Q:</strong> ${escapeHtml(item.question)}</div>
      <div class="history-a"><strong>A:</strong> ${escapeHtml(item.answer)}</div>
    `;
    
    div.addEventListener('click', () => {
      elements.transcriptPlaceholder.classList.add('hidden');
      elements.speechTranscript.classList.remove('hidden');
      elements.speechTranscript.textContent = item.question;
      elements.speechTranscript.style.opacity = '1.0';
      
      elements.answerPlaceholder.classList.add('hidden');
      elements.answerContent.classList.remove('hidden');
      elements.answerContent.textContent = item.answer;
      elements.answerPanel.classList.add('active-glow');
      
      closeHistoryDrawer();
    });

    elements.historyList.appendChild(div);
  });
}

function clearHistory() {
  if (confirm("Are you sure you want to clear current session feed history?")) {
    state.history = [];
    localStorage.removeItem('copilot_history');
    renderHistory();
  }
}

function escapeHtml(unsafe) {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
