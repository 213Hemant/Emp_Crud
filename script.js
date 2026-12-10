let allEmployees = [];

// Automatically detect Render URL when deployed, or fallback to localhost
const baseInput = document.getElementById('baseUrl');
baseInput.value = window.location.protocol.startsWith('http')
  ? window.location.origin
  : 'http://127.0.0.1:8000';

const getBaseUrl = () => baseInput.value.replace(/\/$/, '');
const val = (id) => document.getElementById(id).value.trim();

function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `show ${type}`;
  setTimeout(() => {
    toast.className = '';
  }, 3500);
}

async function apiRequest(endpoint, method = 'GET', body = null) {
  const res = await fetch(getBaseUrl() + endpoint, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : null,
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || 'Request failed');
  }
  return data;
}

// 1. GET ALL EMPLOYEES
async function loadAllEmployees() {
  try {
    allEmployees = await apiRequest('/employees');
    renderTable(allEmployees);
  } catch (err) {
    showToast(err.message, 'error');
    document.getElementById('employeeTableBody').innerHTML =
      `<tr><td colspan="7" class="table-error">Failed to load: ${err.message}</td></tr>`;
  }
}

function renderTable(list) {
  const tbody = document.getElementById('employeeTableBody');
  document.getElementById('empCount').textContent = `${list.length} Employee${list.length === 1 ? '' : 's'}`;

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="table-status">No employees found.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(emp => `
    <tr>
      <td><strong>#${emp.emp_id}</strong></td>
      <td>${emp.first_name}</td>
      <td>${emp.last_name}</td>
      <td>${emp.email}</td>
      <td>${emp.department || '-'}</td>
      <td>₹${Number(emp.salary).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
      <td>
        <div class="action-btns">
          <button class="btn-sm" onclick="prefillEdit(${emp.emp_id})">Edit</button>
          <button class="btn-sm btn-warn" onclick="prefillSalary(${emp.emp_id}, ${emp.salary})">Salary</button>
          <button class="btn-sm btn-danger" onclick="confirmDelete(${emp.emp_id})">Delete</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function filterTable() {
  const query = val('quickFilter').toLowerCase();
  const filtered = allEmployees.filter(emp =>
    String(emp.emp_id).includes(query) ||
    emp.first_name.toLowerCase().includes(query) ||
    emp.last_name.toLowerCase().includes(query) ||
    emp.email.toLowerCase().includes(query) ||
    (emp.department && emp.department.toLowerCase().includes(query))
  );
  renderTable(filtered);
}

// Prefill forms from table row buttons
function prefillEdit(id) {
  const emp = allEmployees.find(e => e.emp_id === id);
  if (!emp) return;
  document.getElementById('updId').value = emp.emp_id;
  document.getElementById('updFirst').value = emp.first_name;
  document.getElementById('updLast').value = emp.last_name;
  document.getElementById('updEmail').value = emp.email;
  document.getElementById('updDept').value = emp.department || '';
  document.getElementById('updSalary').value = emp.salary;
  document.getElementById('updFirst').focus();
  showToast(`Loaded #${id} into Update form`);
}

function prefillSalary(id, currentSalary) {
  document.getElementById('patchId').value = id;
  document.getElementById('patchSalary').value = currentSalary;
  document.getElementById('patchSalary').focus();
}

// 2. GET SINGLE EMPLOYEE
async function getSingleEmployee() {
  const id = val('lookupId');
  if (!id) return showToast('Please enter an Employee ID', 'error');

  const box = document.getElementById('lookupResult');
  try {
    const emp = await apiRequest(`/employees/${id}`);
    box.style.display = 'block';
    box.innerHTML = `
      <strong>#${emp.emp_id} &mdash; ${emp.first_name} ${emp.last_name}</strong><br>
      Email: ${emp.email}<br>
      Department: ${emp.department || 'N/A'}<br>
      Salary: ₹${Number(emp.salary).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
    `;
  } catch (err) {
    box.style.display = 'block';
    box.innerHTML = `<span class="lookup-error">${err.message}</span>`;
  }
}

// 3. CREATE EMPLOYEE
async function createEmployee() {
  const payload = {
    emp_id: Number(val('addId')),
    first_name: val('addFirst'),
    last_name: val('addLast'),
    email: val('addEmail'),
    department: val('addDept') || null,
    salary: Number(val('addSalary'))
  };

  if (!payload.emp_id || !payload.first_name || !payload.last_name || !payload.email || !payload.salary) {
    return showToast('Please fill all required fields', 'error');
  }

  try {
    const res = await apiRequest('/employees', 'POST', payload);
    showToast(res.message);
    ['addId', 'addFirst', 'addLast', 'addEmail', 'addDept', 'addSalary'].forEach(id => {
      document.getElementById(id).value = '';
    });
    loadAllEmployees();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// 4. UPDATE EMPLOYEE (PUT)
async function updateEmployee() {
  const id = val('updId');
  if (!id) return showToast('Employee ID is required', 'error');

  const payload = {
    first_name: val('updFirst'),
    last_name: val('updLast'),
    email: val('updEmail'),
    department: val('updDept') || null,
    salary: Number(val('updSalary'))
  };

  try {
    const res = await apiRequest(`/employees/${id}`, 'PUT', payload);
    showToast(res.message);
    loadAllEmployees();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// 5. PATCH SALARY
async function patchSalary() {
  const id = val('patchId');
  const salary = Number(val('patchSalary'));
  if (!id || !salary) return showToast('Enter both ID and new salary', 'error');

  try {
    const res = await apiRequest(`/employees/${id}/salary`, 'PATCH', { salary });
    showToast(res.message);
    loadAllEmployees();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// 6. DELETE EMPLOYEE
async function confirmDelete(id) {
  if (!confirm(`Are you sure you want to delete Employee #${id}?`)) return;
  try {
    const res = await apiRequest(`/employees/${id}`, 'DELETE');
    showToast(res.message);
    loadAllEmployees();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function deleteById() {
  const id = val('lookupId');
  if (!id) return showToast('Please enter an Employee ID', 'error');
  confirmDelete(id);
}

// =====================================================
// FLOATING CHATBOT CONTROLLER LOGIC
// =====================================================
function toggleChat() {
  const chatWindow = document.getElementById('chatWindow');
  const toggleBtn = document.getElementById('chatToggleBtn');
  
  if (chatWindow.style.display === 'none') {
    chatWindow.style.display = 'flex';
    toggleBtn.style.display = 'none';
    document.getElementById('chatInput').focus();
  } else {
    chatWindow.style.display = 'none';
    toggleBtn.style.display = 'block';
  }
}

function appendMessage(text, className) {
  const chatMessages = document.getElementById('chatMessages');
  const msgDiv = document.createElement('div');
  msgDiv.className = `message ${className}`;
  msgDiv.textContent = text;
  chatMessages.appendChild(msgDiv);
  chatMessages.scrollTop = chatMessages.scrollHeight; // Auto-scroll
  return msgDiv;
}

async function handleChatSubmission(messageText) {
  if (!messageText) return;

  // Render user bubble
  appendMessage(messageText, 'user-msg');

  // Create temporary loading state bubble for the bot
  const loadingBubble = appendMessage('Thinking...', 'bot-msg');

  try {
    const data = await apiRequest('/chat', 'POST', { message: messageText });
    loadingBubble.textContent = data.response;
  } catch (err) {
    loadingBubble.textContent = `⚠️ Error: ${err.message}`;
    loadingBubble.style.color = 'var(--danger)';
  }
}

function submitChatMessage(event) {
  event.preventDefault();
  const inputEl = document.getElementById('chatInput');
  const query = inputEl.value.trim();
  if (!query) return;
  
  inputEl.value = '';
  handleChatSubmission(query);
}

function sendQuickPrompt(promptText) {
  handleChatSubmission(promptText);
}

// Load data on page startup
loadAllEmployees();

