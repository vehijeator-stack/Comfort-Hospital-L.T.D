const loginScreen = document.getElementById('loginScreen');
const appShell = document.getElementById('appShell');
const loginForm = document.getElementById('loginForm');
const registrationForm = document.getElementById('registrationForm');
const logoutButton = document.getElementById('logoutButton');
const loginMessage = document.getElementById('loginMessage');
const registrationMessage = document.getElementById('registrationMessage');
const staffRequestsList = document.getElementById('staffRequestsList');
const staffRequestsMessage = document.getElementById('staffRequestsMessage');
const menuToggle = document.getElementById('menuToggle');
const sidebar = document.getElementById('sidebar');
const loginEmailInput = document.getElementById('loginEmail');
const loginPasswordInput = document.getElementById('loginPassword');
const rememberMeCheckbox = document.getElementById('rememberMe');
const passwordToggleButton = document.getElementById('loginPasswordToggle');

let state = {
  patients: [],
  appointments: [],
  billing: [],
  inventory: []
};
let currentUserRole = 'staff';
let csrfToken = '';

const navButtons = document.querySelectorAll('.nav-item');
const tabPanels = document.querySelectorAll('.tab-panel');
const pageTitle = document.getElementById('pageTitle');

const patientList = document.getElementById('patientList');
const patientCountBadge = document.getElementById('patientCountBadge');
const patientForm = document.getElementById('patientForm');
const appointmentList = document.getElementById('appointmentList');
const appointmentSummaryBadge = document.getElementById('appointmentSummaryBadge');
const appointmentForm = document.getElementById('appointmentForm');
const billingList = document.getElementById('billingList');
const billingTotalBadge = document.getElementById('billingTotalBadge');
const billingForm = document.getElementById('billingForm');
const inventoryList = document.getElementById('inventoryList');
const inventoryAlertBadge = document.getElementById('inventoryAlertBadge');
const inventoryForm = document.getElementById('inventoryForm');
const statsGrid = document.getElementById('statsGrid');
const todayAppointments = document.getElementById('todayAppointments');
const appointmentCountBadge = document.getElementById('appointmentCountBadge');
const departmentChart = document.getElementById('departmentChart');
const activityFeed = document.getElementById('activityFeed');
const revenueSummary = document.getElementById('revenueSummary');
const globalSearch = document.getElementById('globalSearch');

function getToday() {
  const date = new Date();
  return date.toISOString().split('T')[0];
}

function prettyMoney(value) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0
  }).format(value);
}

function showApp() {
  if (loginScreen) loginScreen.classList.add('hidden');
  if (appShell) appShell.classList.remove('hidden');
}

function setHtml(element, value) {
  if (element) element.innerHTML = value;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function safeText(element, value) {
  if (element) element.textContent = value;
}

async function showAppForUser(user) {
  currentUserRole = user.role;
  showApp();
  navButtons.forEach((button) => {
    const allowed = canAccessTab(user.role, button.dataset.tab);
    button.classList.toggle('hidden', !allowed);
    document.getElementById(button.dataset.tab)?.classList.toggle('hidden', !allowed);
  });
  const receptionist = user.role === 'receptionist';
  ['doctor', 'condition'].forEach((fieldName) => {
    const field = patientForm.elements.namedItem(fieldName);
    if (field) {
      field.required = !receptionist;
      field.closest('label')?.classList.toggle('hidden', receptionist);
    }
  });
  const department = patientForm.elements.namedItem('department');
  if (department && receptionist) department.value = 'General Dentistry';
  setActiveTab('dashboard');
  await loadRecords();
}

function canAccessTab(role, tabName) {
  const permissions = {
    admin: ['dashboard', 'patients', 'appointments', 'billing', 'inventory', 'staff'],
    dentist: ['dashboard', 'patients', 'appointments'],
    receptionist: ['dashboard', 'patients', 'appointments'],
    billing: ['dashboard', 'billing']
  };
  return permissions[role]?.includes(tabName) ?? false;
}

function setRememberMePreference() {
  if (rememberMeCheckbox.checked && loginEmailInput.value.trim()) {
    localStorage.setItem('clinicRememberEmail', loginEmailInput.value.trim());
    localStorage.setItem('clinicRememberMe', 'true');
  } else {
    localStorage.removeItem('clinicRememberEmail');
    localStorage.setItem('clinicRememberMe', 'false');
  }
}

function restoreSavedLogin() {
  const savedEmail = localStorage.getItem('clinicRememberEmail');
  const shouldRemember = localStorage.getItem('clinicRememberMe') === 'true';
  if (shouldRemember && savedEmail) {
    loginEmailInput.value = savedEmail;
    rememberMeCheckbox.checked = true;
  }
}

function togglePasswordVisibility() {
  const isHidden = loginPasswordInput.type === 'password';
  loginPasswordInput.type = isHidden ? 'text' : 'password';
  passwordToggleButton.textContent = isHidden ? 'Hide' : 'Show';
  passwordToggleButton.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
}

function showLogin(message = '') {
  currentUserRole = 'staff';
  appShell.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  loginMessage.textContent = message;
}

async function apiRequest(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? { 'X-CSRF-Token': csrfToken } : {}),
      ...options.headers
    }
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('The server returned an unreadable response. Start server.py and open http://127.0.0.1:5000.');
  }
  if (result.csrfToken) csrfToken = result.csrfToken;
  if (!response.ok) {
    throw new Error(result.error || 'The request could not be completed.');
  }
  return result;
}

async function loadRecords() {
  const [patients, appointments, billing, inventory] = await Promise.all([
    ['admin', 'dentist', 'receptionist', 'billing'].includes(currentUserRole)
      ? apiRequest('/api/patients') : Promise.resolve([]),
    ['admin', 'dentist', 'receptionist'].includes(currentUserRole)
      ? apiRequest('/api/appointments') : Promise.resolve([]),
    ['admin', 'billing'].includes(currentUserRole)
      ? apiRequest('/api/billing') : Promise.resolve([]),
    currentUserRole === 'admin' ? apiRequest('/api/inventory') : Promise.resolve([])
  ]);
  state = { patients, appointments, billing, inventory };
  updateAllRenders();
}

loginForm.addEventListener('submit', (event) => {
  event.preventDefault();

  const email = loginEmailInput.value.trim();
  const password = loginPasswordInput.value;
  loginMessage.textContent = '';
  setRememberMePreference();
  apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  }).then(async ({ user }) => {
    loginForm.reset();
    rememberMeCheckbox.checked = false;
    setRememberMePreference();
    await showAppForUser(user);
  }).catch((error) => {
    showLogin(error.message);
  });
});

passwordToggleButton.addEventListener('click', togglePasswordVisibility);
rememberMeCheckbox.addEventListener('change', setRememberMePreference);
loginEmailInput.addEventListener('input', () => {
  if (!rememberMeCheckbox.checked) return;
  setRememberMePreference();
});

logoutButton.addEventListener('click', () => {
  apiRequest('/api/auth/logout', { method: 'POST' }).then(() => {
    showLogin();
  }).catch((error) => {
    window.alert(error.message);
  });
});

document.getElementById('showRegistration').addEventListener('click', () => {
  loginMessage.textContent = '';
  loginForm.classList.add('hidden');
  registrationForm.classList.remove('hidden');
});

document.getElementById('showLogin').addEventListener('click', () => {
  registrationMessage.textContent = '';
  registrationForm.classList.add('hidden');
  loginForm.classList.remove('hidden');
});

registrationForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const formData = new FormData(registrationForm);
  registrationMessage.textContent = '';
  registrationMessage.classList.remove('success');
  apiRequest('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: formData.get('fullName'),
      email: formData.get('email'),
      password: formData.get('password')
    })
  }).then((result) => {
    registrationForm.reset();
    registrationMessage.textContent = result.message;
    registrationMessage.classList.add('success');
  }).catch((error) => {
    registrationMessage.textContent = error.message;
  });
});

function setActiveTab(tabName) {
  if (!canAccessTab(currentUserRole, tabName)) tabName = 'dashboard';
  navButtons.forEach((button) => {
    const active = button.dataset.tab === tabName;
    button.classList.toggle('active', active);
  });

  tabPanels.forEach((panel) => {
    panel.classList.toggle('active', panel.id === tabName);
  });

  const titles = {
    dashboard: 'Overview',
    patients: 'Patients',
    appointments: 'Visits',
    billing: 'Billing',
    inventory: 'Stock',
    staff: 'Staff approvals'
  };

  safeText(pageTitle, titles[tabName] || 'Overview');
  if (tabName === 'staff') loadStaffRequests();
}

async function loadStaffRequests() {
  staffRequestsMessage.textContent = '';
  staffRequestsList.replaceChildren();
  try {
    const requests = await apiRequest('/api/staff/requests');
    if (!requests.length) {
      staffRequestsMessage.textContent = 'There are no pending staff requests.';
      return;
    }
    requests.forEach((request) => {
      const card = document.createElement('div');
      card.className = 'patient-card';
      const details = document.createElement('div');
      const name = document.createElement('h4');
      name.textContent = request.fullName;
      const email = document.createElement('div');
      email.className = 'meta';
      email.textContent = request.email;
      details.append(name, email);

      const actions = document.createElement('div');
      actions.className = 'card-actions';
      const role = document.createElement('select');
      role.setAttribute('aria-label', `Role for ${request.fullName}`);
      [
        ['dentist', 'Dentist / clinician'],
        ['receptionist', 'Receptionist'],
        ['billing', 'Billing staff']
      ].forEach(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        role.append(option);
      });
      const approve = document.createElement('button');
      approve.className = 'action-button';
      approve.type = 'button';
      approve.textContent = 'Approve';
      approve.addEventListener('click', () => moderateStaffRequest(request.id, true, role.value));
      const reject = document.createElement('button');
      reject.className = 'action-button delete';
      reject.type = 'button';
      reject.textContent = 'Reject';
      reject.addEventListener('click', () => moderateStaffRequest(request.id, false));
      actions.append(role, approve, reject);
      card.append(details, actions);
      staffRequestsList.append(card);
    });
  } catch (error) {
    staffRequestsMessage.textContent = error.message;
  }
}

async function moderateStaffRequest(userId, approve, role = 'receptionist') {
  try {
    await apiRequest(
      approve ? `/api/staff/requests/${userId}/approve` : `/api/staff/requests/${userId}`,
      {
        method: approve ? 'POST' : 'DELETE',
        ...(approve ? { body: JSON.stringify({ role }) } : {})
      }
    );
    await loadStaffRequests();
  } catch (error) {
    staffRequestsMessage.textContent = error.message;
  }
}

function renderStats() {
  const todayAppointmentsCount = state.appointments.filter((appointment) => appointment.date === getToday()).length;
  const openInvoices = state.billing.filter((invoice) => invoice.status !== 'Paid').length;
  const lowStockItems = state.inventory.filter((item) => item.quantity <= item.reorderLevel).length;
  const cards = [
    ...(['admin', 'dentist', 'receptionist'].includes(currentUserRole)
      ? [
          { label: 'Patients', value: state.patients.length.toLocaleString(), meta: 'In records' },
          { label: "Today's visits", value: todayAppointmentsCount.toLocaleString(), meta: 'Scheduled' }
        ]
      : []),
    ...(['admin', 'billing'].includes(currentUserRole)
      ? [{ label: 'Open invoices', value: openInvoices.toLocaleString(), meta: 'Not paid' }]
      : []),
    ...(currentUserRole === 'admin'
      ? [{ label: 'Low stock items', value: lowStockItems.toLocaleString(), meta: 'At reorder level' }]
      : [])
  ];

  setHtml(statsGrid, cards.map((card) => `
    <div class="stat-card">
      <span class="label">${card.label}</span>
      <div class="value">${card.value}</div>
      <div class="meta"><span>${card.meta}</span></div>
    </div>
  `).join(''));
}

function renderDashboard() {
  const appointmentPanels = [todayAppointments, departmentChart]
    .map((element) => element.closest('.panel'));
  appointmentPanels.forEach((panel) => {
    panel?.classList.toggle('hidden', !['admin', 'dentist', 'receptionist'].includes(currentUserRole));
  });
  revenueSummary.closest('.panel')?.classList.toggle('hidden', !['admin', 'billing'].includes(currentUserRole));
  const today = state.appointments.filter((appointment) => appointment.date === getToday());
  safeText(appointmentCountBadge, `${today.length} scheduled`);

  setHtml(todayAppointments, today.length
    ? today.map((item) => `
      <div class="item-row">
        <div>
          <strong>${escapeHtml(item.patient)}</strong>
          <div class="meta">${escapeHtml(item.time)} • ${escapeHtml(item.department)}</div>
        </div>
        <span class="status-pill-inline ${escapeHtml(item.status.toLowerCase().replace(/\s+/g, '-'))}">${escapeHtml(item.status)}</span>
      </div>
    `).join('')
    : '<div class="item-row"><div><strong>No appointments</strong><div class="meta">No cases scheduled for today</div></div></div>');

  const departmentCounts = state.appointments.reduce((counts, appointment) => {
    counts[appointment.department] = (counts[appointment.department] || 0) + 1;
    return counts;
  }, {});
  const departmentData = Object.entries(departmentCounts);

  setHtml(departmentChart, departmentData.length ? departmentData.map(([department, count]) => `
    <div class="chart-row">
      <span style="min-width: 96px; font-size: 13px; color: var(--muted);">${escapeHtml(department)}</span>
      <div class="chart-bar">
        <span class="chart-fill" style="width: ${Math.max(8, (count / state.appointments.length) * 100)}%"></span>
      </div>
      <strong style="font-size: 12px; min-width: 32px; text-align: right;">${count}</strong>
    </div>
  `).join('') : '<div class="item-row"><div class="meta">No appointments recorded</div></div>');

  const recentAppointments = [...state.appointments].slice(0, 5);
  setHtml(activityFeed, recentAppointments.length ? recentAppointments.map((item) => `
    <div class="timeline-item">
      <strong>${escapeHtml(item.patient)}</strong>
      <div class="meta">${escapeHtml(item.date)} • ${escapeHtml(item.time)} • ${escapeHtml(item.department)}</div>
    </div>
  `).join('') : '<div class="meta">No recent appointments</div>');

  const totalBilling = state.billing.reduce((sum, invoice) => sum + invoice.amount, 0);
  const unpaidBilling = state.billing
    .filter((invoice) => invoice.status !== 'Paid')
    .reduce((sum, invoice) => sum + invoice.amount, 0);
  setHtml(revenueSummary, `
    <div class="revenue-metric">
      <span class="meta">Total invoiced</span>
      <strong>${prettyMoney(totalBilling)}</strong>
    </div>
    <div class="revenue-metric">
      <span class="meta">Unpaid invoices</span>
      <strong>${prettyMoney(unpaidBilling)}</strong>
    </div>
    <div class="revenue-metric">
      <span class="meta">Avg. invoice</span>
      <strong>${prettyMoney(state.billing.length ? totalBilling / state.billing.length : 0)}</strong>
    </div>
  `);
}

function renderPatients() {
  if (currentUserRole === 'billing') {
    setHtml(patientList, '<div class="patient-card"><div class="meta">Patient directory details are restricted to your billing workflow.</div></div>');
    return;
  }
  const search = globalSearch.value.trim().toLowerCase();
  const filtered = state.patients.filter((patient) => {
    if (!search) return true;
    return `${patient.name} ${patient.department} ${patient.doctor} ${patient.condition}`.toLowerCase().includes(search);
  });

  setHtml(patientList, filtered.length
    ? filtered.map((patient) => `
      <div class="patient-card">
        <div>
          <h4>${escapeHtml(patient.name)}</h4>
          <div class="meta">${escapeHtml(patient.age)} yrs • ${escapeHtml(patient.department)}</div>
          ${currentUserRole === 'receptionist' ? '' : `<div class="meta">Condition: ${escapeHtml(patient.condition)}</div>`}
        </div>
        <div class="card-actions">
          <span class="status-pill-inline ${escapeHtml(patient.status.toLowerCase().replace(/\s+/g, '-'))}">${escapeHtml(patient.status)}</span>
          ${currentUserRole === 'admin' ? `<button class="action-button delete" data-delete-patient="${patient.id}">Delete</button>` : ''}
        </div>
      </div>
    `).join('')
    : '<div class="patient-card"><div><h4>No patients found</h4><div class="meta">Try another search</div></div></div>');

  safeText(patientCountBadge, `${filtered.length} patients`);
}

function renderAppointments() {
  const search = globalSearch.value.trim().toLowerCase();
  const filtered = state.appointments.filter((appointment) => {
    if (!search) return true;
    return `${appointment.patient} ${appointment.doctor} ${appointment.department} ${appointment.status}`.toLowerCase().includes(search);
  });

  safeText(appointmentSummaryBadge, `${filtered.length} booked`);
  setHtml(appointmentList, filtered.length
    ? filtered.map((appointment) => `
      <div class="appointment-card">
        <div>
          <h4>${escapeHtml(appointment.patient)}</h4>
          <div class="meta">${escapeHtml(appointment.date)} • ${escapeHtml(appointment.time)}</div>
          <div class="meta">${escapeHtml(appointment.department)} • ${escapeHtml(appointment.doctor)}</div>
        </div>
        <div class="card-actions">
          <span class="status-pill-inline ${escapeHtml(appointment.status.toLowerCase().replace(/\s+/g, '-'))}">${escapeHtml(appointment.status)}</span>
          ${currentUserRole === 'admin' ? `<button class="action-button delete" data-delete-appointment="${appointment.id}">Delete</button>` : ''}
        </div>
      </div>
    `).join('')
    : '<div class="appointment-card"><div><h4>No appointments found</h4><div class="meta">Schedule a new visit</div></div></div>');
}

function renderBilling() {
  const search = globalSearch.value.trim().toLowerCase();
  const filtered = state.billing.filter((invoice) => {
    if (!search) return true;
    return `${invoice.patient} ${invoice.service} ${invoice.status}`.toLowerCase().includes(search);
  });

  const total = filtered.reduce((sum, item) => sum + item.amount, 0);
  safeText(billingTotalBadge, prettyMoney(total));

  setHtml(billingList, filtered.length
    ? filtered.map((invoice) => `
        <div class="invoice-card">
          <div>
            <h4>${escapeHtml(invoice.patient)}</h4>
            <div class="meta">${escapeHtml(invoice.service)}</div>
            <div class="meta">Due: ${escapeHtml(invoice.dueDate)}</div>
          </div>
          <div class="card-actions">
            <strong>${prettyMoney(invoice.amount)}</strong>
            <span class="status-pill-inline ${escapeHtml(invoice.status.toLowerCase().replace(/\s+/g, '-'))}">${escapeHtml(invoice.status)}</span>
            ${currentUserRole === 'admin' ? `<button class="action-button delete" data-delete-billing="${invoice.id}">Delete</button>` : ''}
          </div>
        </div>
    `).join('')
    : '<div class="invoice-card"><div><h4>No bills found</h4><div class="meta">No billing data matches your search</div></div></div>');
}

function renderInventory() {
  const search = globalSearch.value.trim().toLowerCase();
  const filtered = state.inventory.filter((item) => {
    if (!search) return true;
    return `${item.name} ${item.category}`.toLowerCase().includes(search);
  });

  const lowStock = filtered.filter((item) => item.quantity <= item.reorderLevel).length;
  safeText(inventoryAlertBadge, `${lowStock} low stock`);

  setHtml(inventoryList, filtered.length
    ? filtered.map((item) => `
      <div class="inventory-card">
        <div>
          <h4>${escapeHtml(item.name)}</h4>
          <div class="meta">${escapeHtml(item.category)} • Qty: ${escapeHtml(item.quantity)}</div>
          <div class="meta">Unit cost: ${prettyMoney(item.unitCost)}</div>
        </div>
        <div class="card-actions">
          <span class="status-pill-inline ${item.quantity <= item.reorderLevel ? 'danger' : 'success'}">${item.quantity <= item.reorderLevel ? 'Low stock' : 'Healthy'}</span>
          ${currentUserRole === 'admin' ? `<button class="action-button delete" data-delete-inventory="${item.id}">Delete</button>` : ''}
        </div>
      </div>
    `).join('')
    : '<div class="inventory-card"><div><h4>No inventory items found</h4><div class="meta">No records match your search</div></div></div>');
}

function populateSelects() {
  const patientOptions = state.patients.map((patient) => {
    const name = escapeHtml(patient.name);
    return `<option value="${name}">${name}</option>`;
  }).join('');
  const appointmentSelect = document.getElementById('appointmentPatient');
  const billingSelect = document.getElementById('billingPatient');
  if (appointmentSelect) appointmentSelect.innerHTML = patientOptions || '<option value="">No patients available</option>';
  if (billingSelect) billingSelect.innerHTML = patientOptions || '<option value="">No patients available</option>';
}

function updateAllRenders() {
  renderStats();
  renderDashboard();
  renderPatients();
  renderAppointments();
  renderBilling();
  renderInventory();
  populateSelects();
}

navButtons.forEach((button) => {
  button.addEventListener('click', () => {
    setActiveTab(button.dataset.tab);
    sidebar.classList.remove('menu-open');
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', 'Open navigation menu');
  });
});

menuToggle.addEventListener('click', () => {
  const isOpen = sidebar.classList.toggle('menu-open');
  menuToggle.setAttribute('aria-expanded', String(isOpen));
  menuToggle.setAttribute('aria-label', isOpen ? 'Close navigation menu' : 'Open navigation menu');
});

globalSearch.addEventListener('input', () => {
  renderPatients();
  renderAppointments();
  renderBilling();
  renderInventory();
});

patientForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const formData = new FormData(patientForm);
  const patient = {
    name: formData.get('name').toString().trim(),
    age: Number(formData.get('age')),
    department: formData.get('department').toString(),
    doctor: formData.get('doctor').toString().trim(),
    condition: formData.get('condition').toString().trim(),
    status: formData.get('status').toString()
  };

  if (!patient.name) return;

  try {
    state.patients.unshift(await apiRequest('/api/patients', {
      method: 'POST',
      body: JSON.stringify(patient)
    }));
    patientForm.reset();
    updateAllRenders();
  } catch (error) {
    window.alert(error.message);
  }
});

appointmentForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const formData = new FormData(appointmentForm);
  const appointment = {
    patient: formData.get('patient').toString(),
    date: formData.get('date').toString(),
    time: formData.get('time').toString(),
    doctor: formData.get('doctor').toString().trim(),
    department: formData.get('department').toString(),
    status: formData.get('status').toString()
  };

  try {
    state.appointments.unshift(await apiRequest('/api/appointments', {
      method: 'POST',
      body: JSON.stringify(appointment)
    }));
    appointmentForm.reset();
    updateAllRenders();
  } catch (error) {
    window.alert(error.message);
  }
});

billingForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const formData = new FormData(billingForm);
  const invoice = {
    patient: formData.get('patient').toString(),
    amount: Number(formData.get('amount')),
    dueDate: formData.get('dueDate').toString(),
    service: formData.get('service').toString().trim(),
    status: formData.get('status').toString()
  };

  try {
    state.billing.unshift(await apiRequest('/api/billing', {
      method: 'POST',
      body: JSON.stringify(invoice)
    }));
    billingForm.reset();
    updateAllRenders();
  } catch (error) {
    window.alert(error.message);
  }
});

inventoryForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const formData = new FormData(inventoryForm);
  const item = {
    name: formData.get('name').toString().trim(),
    category: formData.get('category').toString(),
    quantity: Number(formData.get('quantity')),
    unitCost: Number(formData.get('unitCost')),
    reorderLevel: Number(formData.get('reorderLevel'))
  };

  if (!item.name) return;

  try {
    state.inventory.unshift(await apiRequest('/api/inventory', {
      method: 'POST',
      body: JSON.stringify(item)
    }));
    inventoryForm.reset();
    updateAllRenders();
  } catch (error) {
    window.alert(error.message);
  }
});

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const deleteButton = event.target.closest('[data-delete-patient], [data-delete-appointment], [data-delete-billing], [data-delete-inventory]');
  if (!deleteButton) return;

  const patientId = deleteButton.getAttribute('data-delete-patient');
  if (patientId) {
    deleteRecord('patients', patientId);
    return;
  }

  const appointmentId = deleteButton.getAttribute('data-delete-appointment');
  if (appointmentId) {
    deleteRecord('appointments', appointmentId);
    return;
  }

  const billingId = deleteButton.getAttribute('data-delete-billing');
  if (billingId) {
    deleteRecord('billing', billingId);
    return;
  }

  const inventoryId = deleteButton.getAttribute('data-delete-inventory');
  if (inventoryId) {
    deleteRecord('inventory', inventoryId);
  }
});

async function deleteRecord(collection, recordId) {
  const endpoint = {
    patients: 'patients',
    appointments: 'appointments',
    billing: 'billing',
    inventory: 'inventory'
  }[collection];
  try {
    await apiRequest(`/api/${endpoint}/${recordId}`, { method: 'DELETE' });
    state[collection] = state[collection].filter((record) => String(record.id) !== recordId);
    updateAllRenders();
  } catch (error) {
    window.alert(error.message);
  }
}

document.getElementById('refreshStaffRequests').addEventListener('click', loadStaffRequests);

async function restoreSession() {
  try {
    const result = await apiRequest('/api/auth/session');
    if (result.authenticated) {
      await showAppForUser(result.user);
    } else {
      showLogin();
    }
  } catch (error) {
    showLogin(`Unable to connect to the server: ${error.message}`);
  }
}

restoreSavedLogin();
restoreSession();
