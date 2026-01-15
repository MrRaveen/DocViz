const { invoke } = window.__TAURI__.core;

// --- STATE MANAGEMENT ---
let currentContainerId = null; // The currently selected ID
const logOffsets = {};         // Stores "Clear" timestamps
let isFetching = false;        // Prevents stacked requests

// --- 0. UI HELPERS ---
function showLoading(msg = "Processing...") {
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    document.getElementById('loading-text').innerText = msg;
    overlay.style.display = 'flex';
  }
}

function hideLoading() {
  const overlay = document.getElementById('loading-overlay');
  if (overlay) overlay.style.display = 'none';
}

// --- 1. THE ROBUST POLLING LOOP (Heartbeat) ---
// This runs automatically every 2 seconds.
setInterval(async () => {
  // If no container is selected, or we are already waiting for a fetch, skip.
  if (!currentContainerId || isFetching) return;

  isFetching = true;
  await fetchLogs();
  isFetching = false;
}, 2000);

// --- 2. LOG FETCHING ---
async function fetchLogs() {
  if (!currentContainerId) return;

  const logsDiv = document.getElementById("logs");
  const sinceTimestamp = logOffsets[currentContainerId] || 0;

  try {
    const logs = await invoke("get_container_logs", { id: currentContainerId, since: sinceTimestamp });
    
    // Only update UI if the logs have actually changed or it's a fresh load
    // (Optimization: We read current text to avoid flickering)
    const currentText = logsDiv.textContent;
    
    if (!logs || logs.trim() === "") {
        // Only show placeholder if empty AND we aren't showing a "Cleared" message already
        if (!currentText.includes("Cleared") && !currentText.includes("No logs")) {
           if (sinceTimestamp > 0) {
              logsDiv.innerHTML = "<div class='log-placeholder'>Logs cleared. Waiting for new logs...</div>";
           } else {
              logsDiv.innerHTML = "<div class='log-placeholder'>No logs available.</div>";
           }
        }
    } else {
        // Update DOM
        if (logs !== currentText) {
           const isScrolledToBottom = logsDiv.scrollHeight - logsDiv.scrollTop <= logsDiv.clientHeight + 100;
           logsDiv.textContent = logs;
           
           if (isScrolledToBottom) {
             logsDiv.scrollTop = logsDiv.scrollHeight;
           }
        }
    }
  } catch (err) {
    console.error("Poll error:", err);
  }
}

// --- 3. GLOBAL ACTIONS ---
document.getElementById('stop-all-btn').onclick = async () => {
  if (confirm("Are you sure you want to STOP ALL running containers?")) {
    showLoading("Stopping all containers...");
    try {
      const msg = await invoke("stop_all_containers");
      alert(msg);
      await refreshSidebar();
    } catch (err) {
      alert("Error: " + err);
    } finally {
      hideLoading();
    }
  }
};

document.getElementById('clear-logs-btn').onclick = () => {
  if (!currentContainerId) return;

  const logsDiv = document.getElementById("logs");
  logsDiv.innerHTML = "<div class='log-placeholder'>Logs cleared. Waiting for new logs...</div>";

  // Set the "Since" timestamp to NOW
  logOffsets[currentContainerId] = Math.floor(Date.now() / 1000);
};

// --- 4. SELECTION LOGIC ---
async function selectContainer(id, rowElement) {
  // 1. Set State
  currentContainerId = id;
  
  // 2. Visual Highlight
  document.querySelectorAll('.container-row').forEach(r => r.classList.remove('active'));
  if (rowElement) rowElement.classList.add('active');

  // 3. Show loading state immediately
  const logsDiv = document.getElementById("logs");
  logsDiv.innerHTML = "<div class='log-placeholder'>Fetching logs...</div>";

  // 4. Force an immediate fetch (don't wait for the 2s heartbeat)
  isFetching = true;
  await fetchLogs();
  isFetching = false;
}

// --- 5. SIDEBAR REFRESH ---
async function refreshSidebar() {
  const sidebar = document.getElementById("sidebar");
  
  try {
    const jsonString = await invoke("get_docker_containers");
    const containers = JSON.parse(jsonString);

    if (containers.length === 0) {
      sidebar.innerHTML = "<div style='padding:20px'>No containers found</div>";
      return;
    }

    sidebar.innerHTML = ""; 

    containers.forEach((c) => {
      const div = document.createElement("div");
      
      const isUp = c.State && c.State.toLowerCase() === "running";
      const name = c.Names ? c.Names[0].replace("/", "") : "Unknown";
      const shortId = c.Id.substring(0, 12);
      
      // MAINTAIN SELECTION STATE:
      const isActive = currentContainerId === c.Id ? "active" : "";

      div.className = `container-row ${isActive}`;
      
      // Pass the div itself so we can highlight it
      div.onclick = () => selectContainer(c.Id, div);

      // Buttons
      let actionButtons = '';
      if (isUp) {
        actionButtons = `
          <button class="btn btn-action" onclick="restartContainer(event, '${c.Id}')">↻</button>
          <button class="btn btn-action btn-danger" onclick="stopContainer(event, '${c.Id}')">■</button>
        `;
      } else {
        actionButtons = `
          <button class="btn btn-action" style="background:#9ece6a; color:#1a1b26" onclick="startContainer(event, '${c.Id}')">▶</button>
        `;
      }

      div.innerHTML = `
        <div class="status-dot ${isUp ? 'running' : 'exited'}"></div>
        <div class="container-info">
          <span class="container-name">${name}</span>
          <span class="container-meta">${shortId}</span>
        </div>
        <div class="row-actions">
            ${actionButtons}
        </div>
      `;
      sidebar.appendChild(div);
    });

  } catch (err) {
    console.error("Sidebar Error:", err);
  }
}

// --- 6. INDIVIDUAL ACTIONS ---
window.startContainer = async (e, id) => {
  e.stopPropagation(); 
  showLoading("Starting container...");
  try { await invoke("start_container", { id }); await refreshSidebar(); } 
  catch(err) { alert("Start Failed: " + err); } 
  finally { hideLoading(); }
};

window.stopContainer = async (e, id) => {
  e.stopPropagation();
  if(!confirm("Stop this container?")) return;
  showLoading("Stopping container...");
  try { await invoke("stop_container", { id }); await refreshSidebar(); } 
  catch(err) { alert("Stop Failed: " + err); } 
  finally { hideLoading(); }
};

window.restartContainer = async (e, id) => {
  e.stopPropagation();
  showLoading("Restarting container...");
  try { await invoke("restart_container", { id }); await refreshSidebar(); } 
  catch(err) { alert("Restart Failed: " + err); } 
  finally { hideLoading(); }
};

// Init
refreshSidebar();
// Sidebar refresh loop (independent of logs)
setInterval(refreshSidebar, 5000);