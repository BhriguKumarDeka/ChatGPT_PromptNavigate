console.info("ChatGPT Tree Navigator content script initialized.");

// --- CONSTANTS ---
const DEBOUNCE_MS = 1000;
const MAGIC_HIGHLIGHT_MS = 2000;
const URL_POLL_MS = 1000;
const SCROLL_OBSERVER_OPTS = { root: null, rootMargin: '-40% 0px -60% 0px', threshold: 0 };

// --- STATE MANAGEMENT ---
let isSidebarVisible = true;
let isExportMode = false;
let selectedIndices = new Set();
let currentUrl = location.href;
let debounceTimer = null;
let chatObserver = null;
let scrollObserver = null;
let chatData = [];
let urlCheckInterval = null;

// SEARCH STATE
let searchState = {
  term: "",
  matches: [],
  currentIndex: -1
};

// Prevents observer loops when the script updates the DOM
let isInternalUpdate = false;

// --- 1. UI SETUP ---
/**
 * Constructs the sidebar shell and hooks top-level listeners.
 */
function createSidebar() {
  if (document.getElementById('chat-tree-sidebar')) return;

  const sidebar = document.createElement('div');
  sidebar.id = 'chat-tree-sidebar';
  
  sidebar.innerHTML = `
    <div id="chat-tree-header">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <span class="header-title">PromptNavigate</span>
        <span id="msg-count" style="font-size:0.8em; opacity:0.6;">0</span>
      </div>
      
      <div class="search-container">
        <input type="text" id="tree-search-input" placeholder="Find in chat...">
        
        <button class="search-clear-btn" id="btn-search-clear" style="display:none;" title="Clear Search">
             <svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
        </button>

        <div class="search-actions" style="display:none;" id="search-actions-ui">
            <span class="search-count" id="search-count-text">0/0</span>
            <button class="search-nav-btn" id="btn-search-up" disabled>
                <svg viewBox="0 0 24 24"><path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg>
            </button>
            <button class="search-nav-btn" id="btn-search-down" disabled>
                <svg viewBox="0 0 24 24"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>
            </button>
        </div>
      </div>
    </div>
    
    <div id="tree-content">Loading...</div>
    
    <div id="tree-footer">
      <button id="btn-start-export" class="sidebar-btn btn-primary">Export Chat</button>
      
      <div id="export-controls" style="display:none; flex-direction:column; gap:8px;">
        <div style="font-size:0.8rem; text-align:center; opacity:0.7;">Select prompts to export</div>
        <button id="btn-select-all" class="sidebar-btn" style="background-color:var(--bg-hover); border:1px solid var(--border-subtle);">Select All</button>
        <div class="export-options" style="display: flex; gap: 8px;">
           <button id="btn-export-md" class="sidebar-btn">Markdown</button>
           <button id="btn-export-pdf" class="sidebar-btn" style="background-color:#0d0d0d; color:white; border:none;">PDF</button>
        </div>
        <button id="btn-cancel-export" class="sidebar-btn btn-danger">Cancel</button>
      </div>
    </div>
  `;
  document.body.appendChild(sidebar);

  setupSearchListener();
  setupFooterListeners();
  setupToggleButton();
}

// --- 2. SEARCH ENGINE ---

function setupSearchListener() {
  const searchInput = document.getElementById('tree-search-input');
  const upBtn = document.getElementById('btn-search-up');
  const downBtn = document.getElementById('btn-search-down');
  const clearBtn = document.getElementById('btn-search-clear'); 

  if (!searchInput || !upBtn || !downBtn || !clearBtn) {
    console.warn('Search UI not fully initialized; skipping search listeners.');
    return;
  }
  
  searchInput.addEventListener('input', (e) => {
    const term = e.target.value.toLowerCase();
    searchState.term = term;
    
    clearBtn.style.display = term.length > 0 ? 'flex' : 'none';

    isInternalUpdate = true;
    applySearchHighlights(term);
    setTimeout(() => { isInternalUpdate = false; }, 100);
  });

  clearBtn.addEventListener('click', () => {
      searchInput.value = ""; 
      searchInput.focus();
      clearBtn.style.display = 'none'; 
      isInternalUpdate = true;
      applySearchHighlights(""); 
      setTimeout(() => { isInternalUpdate = false; }, 100);
  });

  upBtn.addEventListener('click', () => navigateSearch(-1));
  downBtn.addEventListener('click', () => navigateSearch(1));
  
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        if (e.shiftKey) navigateSearch(-1);
        else navigateSearch(1);
    }
  });
}

function applySearchHighlights(term) {
    chatData.forEach(item => {
      if (item.textDiv && document.body.contains(item.textDiv)) {
        item.textDiv.innerHTML = item.originalHtml;
      }
    });
    
    searchState.matches = [];
    searchState.currentIndex = -1;
    const actionsUI = document.getElementById('search-actions-ui');

    if (!actionsUI) {
        console.warn('Search actions UI missing; skipping highlight rendering.');
        return;
    }

    if (!term) {
        actionsUI.style.display = 'none';
        filterSidebar(null); 
        return;
    }

    actionsUI.style.display = 'flex';
    const regex = new RegExp(`(${term})(?![^<]*>)`, 'gi');
    
    chatData.forEach(item => {
        if (!item.textDiv || !document.body.contains(item.textDiv)) return;
        const textContent = item.text.toLowerCase();
        if (textContent.includes(term)) {
           item.textDiv.innerHTML = item.originalHtml.replace(regex, '<mark class="search-highlight">$1</mark>');
        }
    });

    searchState.matches = Array.from(document.querySelectorAll('mark.search-highlight'));
    filterSidebar(term);

    if (searchState.matches.length > 0) {
        navigateSearch(1); 
    } else {
        updateSearchUI();
    }
}

function filterSidebar(term) {
    const nodes = document.querySelectorAll('.tree-node');
    nodes.forEach(node => {
      const index = parseInt(node.getAttribute('data-index'));
      const existingBadge = node.querySelector('.match-badge');
      if (existingBadge) existingBadge.remove();

      if (!term) {
          node.style.display = 'flex';
          return;
      }
      
      const userText = chatData[index].text.toLowerCase();
      const aiText = (chatData[index + 1] && chatData[index + 1].role === 'assistant') 
                     ? chatData[index + 1].text.toLowerCase() : "";

      const isMatch = userText.includes(term) || aiText.includes(term);

      if (isMatch) {
        node.style.display = 'flex';
        if (aiText.includes(term) && !userText.includes(term)) {
            const textSpan = node.querySelector('.node-text-span');
            const badge = document.createElement('span');
            badge.className = 'match-badge';
            badge.innerText = 'Answer';
            textSpan.appendChild(badge);
        }
      } else {
        node.style.display = 'none';
      }
    });
}

function navigateSearch(direction) {
    if (searchState.matches.length === 0) return;

    if (searchState.currentIndex >= 0 && searchState.matches[searchState.currentIndex]) {
        searchState.matches[searchState.currentIndex].classList.remove('active-mark');
    }

    searchState.currentIndex += direction;
    
    if (searchState.currentIndex >= searchState.matches.length) searchState.currentIndex = 0;
    if (searchState.currentIndex < 0) searchState.currentIndex = searchState.matches.length - 1;

    const currentMark = searchState.matches[searchState.currentIndex];
    currentMark.classList.add('active-mark');
    currentMark.scrollIntoView({ behavior: 'smooth', block: 'center' });

    const parentArticle = currentMark.closest('article');
    if (parentArticle) {
        const dataItem = chatData.find(d => d.element === parentArticle);
        if (dataItem) {
             let targetIndex = dataItem.index;
             if (dataItem.role === 'assistant') targetIndex = dataItem.index - 1;
             
             const node = document.querySelector(`.tree-node[data-index="${targetIndex}"]`);
             if (node) node.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    updateSearchUI();
}

function updateSearchUI() {
    const countText = document.getElementById('search-count-text');
    const upBtn = document.getElementById('btn-search-up');
    const downBtn = document.getElementById('btn-search-down');
    
    const total = searchState.matches.length;
    const current = total === 0 ? 0 : searchState.currentIndex + 1;
    
    countText.innerText = `${current}/${total}`;
    upBtn.disabled = total === 0;
    downBtn.disabled = total === 0;
}


// --- 3. SCRAPE & RENDER ---

function scrapeAndRender() {
  const treeContent = document.getElementById('tree-content');
  const scrollPos = treeContent ? treeContent.scrollTop : 0;
  const messages = document.querySelectorAll('article');
  const msgCount = document.getElementById('msg-count');

  if (!treeContent) {
    console.warn('Sidebar container not found; skipping render.');
    return;
  }
  
  chatData = []; 
  messages.forEach((msg, index) => {
    const roleAttr = msg.getAttribute('data-message-author-role');
    const role = roleAttr ? roleAttr : (index % 2 === 0 ? 'user' : 'assistant');
    const textDiv = msg.querySelector('.markdown') || msg.querySelector('.whitespace-pre-wrap');
    const fullText = textDiv ? textDiv.innerText : "";
    
    let cleanHtml = textDiv ? textDiv.innerHTML : "";
    if (cleanHtml.includes('search-highlight')) {
        cleanHtml = cleanHtml.replace(/<mark class="search-highlight[^>]*">(.*?)<\/mark>/g, '$1');
    }

    chatData.push({ 
      index, role, text: fullText, 
      originalHtml: cleanHtml, 
      textDiv, element: msg 
    });
  });

  treeContent.innerHTML = '';
  let userPromptCount = 0;

  chatData.forEach((item) => {
    if (item.role === 'assistant') return;

    userPromptCount++;
    let previewText = item.text.substring(0, 50).replace(/\n/g, ' ');
    if(previewText.length === 0) previewText = "Image/Attachment...";

    const node = document.createElement('div');
    node.className = `tree-node`; 
    node.setAttribute('data-index', item.index);
    
    let checkboxHtml = '';
    if (isExportMode) {
      const isChecked = selectedIndices.has(item.index) ? 'checked' : '';
      checkboxHtml = `<input type="checkbox" class="tree-checkbox" ${isChecked}>`;
    }

    node.innerHTML = `
      ${checkboxHtml}
      <div style="display:flex; gap:8px; align-items:flex-start; width:100%;">
        <span class="node-index">${userPromptCount}</span>
        <span class="node-text-span">${previewText}...</span>
      </div>
    `;

    // --- CLICK HANDLER (UPDATED FOR MAGIC EFFECT) ---
    node.addEventListener('click', (e) => {
      if (isExportMode) {
        const checkbox = node.querySelector('.tree-checkbox');
        checkbox.checked = !checkbox.checked;
        if(checkbox.checked) selectedIndices.add(item.index);
        else selectedIndices.delete(item.index);
      } else {
        // 1. Scroll to message
        item.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        
        // 2. Remove 'magic-highlight' from any other active elements first
        document.querySelectorAll('.magic-highlight').forEach(el => el.classList.remove('magic-highlight'));
        
        // 3. Add the Magic Class (Triggers CSS Animation)
        item.element.classList.add('magic-highlight');
        
        // 4. Remove class after animation (2s) so it can be re-triggered
        setTimeout(() => {
            item.element.classList.remove('magic-highlight');
        }, MAGIC_HIGHLIGHT_MS);
      }
    });
    
    const cbInput = node.querySelector('.tree-checkbox');
    if(cbInput) {
        cbInput.addEventListener('click', (e) => {
            e.stopPropagation();
            if(e.target.checked) selectedIndices.add(item.index);
            else selectedIndices.delete(item.index);
        });
    }

    treeContent.appendChild(node);
  });
  
  if(msgCount) msgCount.innerText = `Prompts: ${userPromptCount}`;
  treeContent.scrollTop = scrollPos;

  const searchInput = document.getElementById('tree-search-input');
  if(searchInput && searchInput.value) {
      isInternalUpdate = true;
      applySearchHighlights(searchInput.value.toLowerCase());
      setTimeout(() => { isInternalUpdate = false; }, 100);
  } else if(!isExportMode) {
      setupScrollSync();
  }
}

function setupToggleButton() {
  const toggleBtn = document.createElement('button');
  toggleBtn.id = 'tree-toggle-btn';
  
  // 1. RIGHT ARROW (>) - Used when sidebar is OPEN (Click to close)
  const iconOpen = `<svg viewBox="0 0 24 24"><path d="M10 8l4 4-4 4"/></svg>`;
  
  // 2. LEFT ARROW (<) - Used when sidebar is CLOSED (Click to open)
  // This is the specific path you requested: m14 8-4 4 4 4
  const iconClosed = `<svg viewBox="0 0 24 24"><path d="m14 8-4 4 4 4"/></svg>`;
  
  // Initial State (Sidebar is Open, so show Right Arrow to close it)
  toggleBtn.innerHTML = iconOpen;
  
  toggleBtn.addEventListener('click', () => {
    const sidebarEl = document.getElementById('chat-tree-sidebar');
    
    sidebarEl.classList.toggle('collapsed');
    toggleBtn.classList.toggle('closed');
    isSidebarVisible = !isSidebarVisible;
    
    // Logic: 
    // If Sidebar is Visible -> Show Right Arrow (>) to push it away.
    // If Sidebar is Hidden  -> Show Left Arrow (<) to pull it out.
    if (isSidebarVisible) {
        toggleBtn.innerHTML = iconOpen;
        document.body.classList.add('chat-tree-open');
    } else {
        toggleBtn.innerHTML = iconClosed;
        document.body.classList.remove('chat-tree-open');
    }
  });
  
  document.body.appendChild(toggleBtn);
}

function setupFooterListeners() {
    const startBtn = document.getElementById('btn-start-export');
    const controls = document.getElementById('export-controls');
    const cancelBtn = document.getElementById('btn-cancel-export');
    const selectAllBtn = document.getElementById('btn-select-all');
    const mdBtn = document.getElementById('btn-export-md');
    const pdfBtn = document.getElementById('btn-export-pdf');

    startBtn.addEventListener('click', () => {
        isExportMode = true;
        selectedIndices.clear(); 
        startBtn.style.display = 'none';
        controls.style.display = 'flex';
        selectAllBtn.innerText = "Select All";
        scrapeAndRender(); 
    });

    cancelBtn.addEventListener('click', () => {
        isExportMode = false;
        startBtn.style.display = 'block';
        controls.style.display = 'none';
        scrapeAndRender(); 
    });

    selectAllBtn.addEventListener('click', () => {
        const userItems = chatData.filter(item => item.role !== 'assistant');
        if (selectedIndices.size === userItems.length) {
            selectedIndices.clear();
            selectAllBtn.innerText = "Select All";
        } else {
            userItems.forEach(item => selectedIndices.add(item.index));
            selectAllBtn.innerText = "Deselect All";
        }
        scrapeAndRender();
    });

    mdBtn.addEventListener('click', () => downloadChat('md'));
    pdfBtn.addEventListener('click', () => downloadChat('pdf'));
}

// --- 3. EXPORT FUNCTIONS ---
function downloadChat(format) {
  if (selectedIndices.size === 0) {
    alert("Please select at least one prompt to export.");
    return;
  }

  const indices = Array.from(selectedIndices).sort((a,b) => a - b);
  const timestamp = new Date().toISOString().slice(0,10);
  const filename = `chatgpt_export_${timestamp}`;

  // --- MARKDOWN EXPORT ---
  if (format === 'md') {
    let content = `# ChatGPT Export - ${timestamp}\n\n`;
    indices.forEach(i => {
      const userMsg = chatData[i];
      const aiMsg = (chatData[i+1] && chatData[i+1].role === 'assistant') ? chatData[i+1] : null;
      content += `## User\n${userMsg.text}\n\n## ChatGPT\n${aiMsg ? aiMsg.text : "[No response]"}\n\n---\n\n`;
    });

    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } 
  
  // --- PDF EXPORT (Smart Page Breaks) ---
  else if (format === 'pdf') {
      if (typeof html2pdf !== 'function') {
        console.error('html2pdf is not available.');
        return;
      }

      const element = document.createElement('div');
      
      // Force width to prevent horizontal cut-off
      element.style.width = '750px'; 
      element.style.padding = '40px'; 
      element.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif'; 
      element.style.backgroundColor = '#ffffff'; 
      element.style.color = '#000000';
      
      element.innerHTML = `
        <style>
          .pdf-wrapper, .pdf-wrapper * { 
            color: #111 !important; 
            background-color: transparent !important; 
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important; 
            box-sizing: border-box; 
          }
          
          /* WRAPPER: The main unit. Try to keep Q&A together. */
          .pdf-wrapper {
            margin-bottom: 30px; /* Big gap for easier cutting */
            page-break-inside: avoid; /* Try not to split a Q&A pair */
          }

          /* USER BUBBLE */
          .user-bubble { 
            background-color: #f5f5f7 !important; 
            padding: 15px 20px; 
            border-radius: 18px; 
            margin-bottom: 15px; 
            font-weight: 500; 
            display: block; 
            width: 100%; 
            line-height: 1.5;
            page-break-inside: avoid; /* Never split inside a prompt */
          }
          .user-bubble p { margin: 0 0 10px 0; }
          
          /* AI TEXT */
          .ai-text { 
            padding: 0 10px; 
            line-height: 1.6; 
            color: #333 !important; 
          }
          
          /* CODE BLOCKS */
          pre, code { 
            background-color: #fbfbfb !important; 
            border: 1px solid #e5e7eb; 
            border-radius: 6px; 
            padding: 8px; 
            font-family: "Menlo", monospace !important; 
            font-size: 0.9em; 
            margin-top: 10px;
            white-space: pre-wrap; 
            page-break-inside: avoid; /* Never split inside code */
          }
          
          img { max-width: 100%; page-break-inside: avoid; }
        </style>

        <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:10px; border-bottom: 2px solid #000; padding-bottom:10px;">
            <span style="font-size:24px; font-weight:700; color:#000;">Chat Export</span>
            <span style="font-size:14px; color:#8e8e93 !important;">${timestamp}</span>
        </div>
      `;

      indices.forEach(i => {
        const userMsg = chatData[i];
        const aiMsg = (chatData[i+1] && chatData[i+1].role === 'assistant') ? chatData[i+1] : null;

        element.innerHTML += `
            <div class="pdf-wrapper">
                <div class="user-bubble">
                    ${userMsg.originalHtml}
                </div>
                <div class="ai-text">
                    ${aiMsg ? aiMsg.originalHtml : "<em>No response</em>"}
                </div>
            </div>
        `;
      });
      
      element.innerHTML += `
        <div style="text-align:right; font-size:10px; color:#aeaeb2 !important; margin-top:50px; text-transform:uppercase; letter-spacing:1px; font-weight:600;">
            exported through PromptNavigate
        </div>
      `;

      const opt = {
        margin:       0.4,
        filename:     `${filename}.pdf`,
        image:        { type: 'jpeg', quality: 0.98 },
        html2canvas:  { 
            scale: 2, 
            useCORS: true, 
            letterRendering: true 
        },
        // THE FIX: Aggressive page breaking
        pagebreak:    { mode: ['avoid-all', 'css', 'legacy'] }, 
        jsPDF:        { unit: 'in', format: 'letter', orientation: 'portrait' }
      };

      const pdfBtn = document.getElementById('btn-export-pdf');
      const originalText = pdfBtn ? pdfBtn.innerText : 'Processing...';
      if (pdfBtn) pdfBtn.innerText = "Processing...";
      
      html2pdf().set(opt).from(element).save().then(() => {
          if (pdfBtn) pdfBtn.innerText = originalText;
      });
  }
}

function setupScrollSync() {
  if (scrollObserver) scrollObserver.disconnect();
  scrollObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const visibleItem = chatData.find(item => item.element === entry.target);
        if (!visibleItem) return;
        let targetIndex = visibleItem.index;
        if (visibleItem.role === 'assistant') targetIndex = visibleItem.index - 1;
        
        const activeNode = document.querySelector(`.tree-node[data-index="${targetIndex}"]`);
        document.querySelectorAll('.tree-node').forEach(n => n.classList.remove('active-node'));
        if (activeNode) {
            activeNode.classList.add('active-node');
            const searchInput = document.getElementById('tree-search-input');
            if(!searchInput.value) {
                activeNode.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }
      }
    });
  }, SCROLL_OBSERVER_OPTS);
  chatData.forEach(item => scrollObserver.observe(item.element));
}

function debouncedScrape() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(scrapeAndRender, DEBOUNCE_MS);
}

function startObserving() {
  try {
    const chatContainer = document.querySelector('main');
    if (!chatContainer) { setTimeout(startObserving, DEBOUNCE_MS); return; }
    if (chatObserver) chatObserver.disconnect();
    chatObserver = new MutationObserver((mutations) => {
      if (isInternalUpdate) return;
      
      const isJustHighlight = mutations.every(m => 
          m.target.classList && m.target.classList.contains('search-highlight')
      );
      if(isJustHighlight) return;

      const hasRelevantChange = mutations.some(m => m.type === 'childList' || m.type === 'characterData');
      if (hasRelevantChange) debouncedScrape();
    });
    chatObserver.observe(chatContainer, { childList: true, subtree: true, characterData: true });
    scrapeAndRender();
  } catch (err) {
    console.error('Failed to start observers', err);
  }
}

function teardown() {
  if (chatObserver) chatObserver.disconnect();
  if (scrollObserver) scrollObserver.disconnect();
  if (debounceTimer) clearTimeout(debounceTimer);
  if (urlCheckInterval) clearInterval(urlCheckInterval);
}

urlCheckInterval = setInterval(() => {
  if (location.href !== currentUrl) {
    currentUrl = location.href;
    const contentEl = document.getElementById('tree-content');
    if (contentEl) contentEl.innerHTML = 'Loading new chat...';
    selectedIndices.clear();
    isExportMode = false;
    startObserving();
  }
}, URL_POLL_MS);

window.addEventListener('beforeunload', teardown);

createSidebar();
startObserving();