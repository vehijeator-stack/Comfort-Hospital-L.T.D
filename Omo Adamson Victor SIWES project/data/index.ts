<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Comfort Clinic</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <div id="loginScreen" class="login-screen">
      <div class="login-card">
        <div class="login-brand">
          <div class="brand-icon">+</div>
          <div>
            <p>Comfort Clinic</p>
            <span>Staff portal</span>
          </div>
        </div>

        <form id="loginForm" class="login-form">
          <h2>Sign in</h2>
          <label>
            Email
            <input type="email" id="loginEmail" autocomplete="username" required />
          </label>

          <label>
            Password
            <input type="password" id="loginPassword" autocomplete="current-password" required />
          </label>

          <p id="loginMessage" class="form-message" role="alert" aria-live="polite"></p>
          <button type="submit" class="primary-button full">Enter</button>
          <button id="showRegistration" class="text-button" type="button">Request a staff account</button>
        </form>

        <form id="registrationForm" class="login-form hidden">
          <h2>Staff registration</h2>
          <label>
            Full name
            <input type="text" name="fullName" maxlength="120" autocomplete="name" required />
          </label>
          <label>
            Work email
            <input type="email" name="email" maxlength="254" autocomplete="email" required />
          </label>
          <label>
            Password (at least 12 characters)
            <input type="password" name="password" minlength="12" autocomplete="new-password" required />
          </label>
          <p id="registrationMessage" class="form-message" role="status" aria-live="polite"></p>
          <button type="submit" class="primary-button full">Submit request</button>
          <button id="showLogin" class="text-button" type="button">Back to sign in</button>
        </form>
      </div>
    </div>

    <div id="appShell" class="app-shell hidden">
      <aside id="sidebar" class="sidebar">
        <div class="brand-block">
          <div class="brand-icon">+</div>
          <div>
            <p class="eyebrow">Clinic</p>
            <h1>Comfort Clinic Hospital</h1>
          </div>
        </div>

        <nav class="nav" aria-label="Main navigation">
          <button class="nav-item active" data-tab="dashboard">
            <span>Overview</span>
          </button>
          <button class="nav-item" data-tab="patients">
            <span>Patients</span>
          </button>
          <button class="nav-item" data-tab="appointments">
            <span>Visits</span>
          </button>
          <button class="nav-item" data-tab="billing">
            <span>Billing</span>
          </button>
          <button class="nav-item" data-tab="inventory">
            <span>Stock</span>
          </button>
          <button id="staffNavItem" class="nav-item hidden" data-tab="staff">
            <span>Staff approvals</span>
          </button>
        </nav>

        <button id="logoutButton" class="logout-button" type="button">Log out</button>

        <div class="status-panel">
          <p>System status</p>
          <div class="status-pill online">
            <span class="dot"></span>
            All services online
          </div>
        </div>
      </aside>

      <main class="main-panel">
        <header class="topbar">
          <button
            id="menuToggle"
            class="menu-toggle"
            type="button"
            aria-label="Open navigation menu"
            aria-controls="sidebar"
            aria-expanded="false"
          >
            <span></span>
            <span></span>
            <span></span>
          </button>
          <div>
            <p class="eyebrow">Clinic system</p>
            <h2 id="pageTitle">Overview</h2>
          </div>
          <div class="topbar-actions">
            <div class="search-box">
              <span>⌕</span>
              <input id="globalSearch" type="text" placeholder="Search..." />
            </div>
            <button class="primary-button">+ New</button>
          </div>
        </header>

        <section id="dashboard" class="tab-panel active">
          <div class="stats-grid" id="statsGrid"></div>

          <div class="content-grid compact-grid">
            <div class="panel compact-panel">
              <div class="panel-header">
                <h3>Today's visits</h3>
                <span class="badge neutral" id="appointmentCountBadge">0</span>
              </div>
              <div id="todayAppointments" class="list-stack"></div>
            </div>

            <div class="panel compact-panel">
              <div class="panel-header">
                <h3>Ward use</h3>
              </div>
              <div id="departmentChart" class="chart-list"></div>
            </div>
          </div>

          <div class="content-grid compact-grid">
            <div class="panel compact-panel">
              <div class="panel-header">
                <h3>Recent updates</h3>
              </div>
              <div id="activityFeed" class="timeline"></div>
            </div>

            <div class="panel compact-panel">
              <div class="panel-header">
                <h3>Income</h3>
              </div>
              <div id="revenueSummary" class="revenue-summary"></div>
            </div>
          </div>
        </section>

        <section id="patients" class="tab-panel">
          <div class="panel two-column compact-two-col">
            <div>
              <div class="panel-header compact">
                <h3>Patients</h3>
                <span class="badge success" id="patientCountBadge">0 patients</span>
              </div>
              <div id="patientList" class="card-list"></div>
            </div>

            <div class="form-panel">
              <h3>New patient</h3>
              <form id="patientForm">
                <div class="field-row two-col">
                  <label>
                    Full name
                    <input type="text" name="name" required />
                  </label>
                  <label>
                    Age
                    <input type="number" name="age" min="0" required />
                  </label>
                </div>

                <div class="field-row two-col">
                  <label>
                    Department
                    <select name="department" required>
                      <option value="Cardiology">Cardiology</option>
                      <option value="Dentist">Dentist</option>
                      <option value="Orthopedics">Orthopedics</option>
                      <option value="Pediatrics">Pediatrics</option>
                    <option value="Optician">Optician</option>
                      <option value="General">General Medicine</option>
                    </select>
                  </label>
                  <label>
                    Doctor
                    <input type="text" name="doctor" required />
                  </label>
                </div>

                <label>
                  Condition
                  <input type="text" name="condition" required />
                </label>

                <label>
                  Status
                  <select name="status">
                    <option value="Admitted">Admitted</option>
                    <option value="Outpatient">Outpatient</option>
                    <option value="Critical">Critical</option>
                    <option value="Recovered">Recovered</option>
                  </select>
                </label>

                <button type="submit" class="primary-button">Save</button>
              </form>
            </div>
          </div>
        </section>

        <section id="appointments" class="tab-panel">
          <div class="panel two-column compact-two-col">
            <div>
              <div class="panel-header compact">
                <h3>Visits</h3>
                <span class="badge primary" id="appointmentSummaryBadge">0 booked</span>
              </div>
              <div id="appointmentList" class="card-list"></div>
            </div>

            <div class="form-panel">
              <h3>Book visit</h3>
              <form id="appointmentForm">
                <label>
                  Patient
                  <select id="appointmentPatient" name="patient" required></select>
                </label>

                <div class="field-row two-col">
                  <label>
                    Date
                    <input type="date" name="date" required />
                  </label>
                  <label>
                    Time
                    <input type="time" name="time" required />
                  </label>
                </div>

                <div class="field-row two-col">
                  <label>
                    Doctor
                    <input type="text" name="doctor" required />
                  </label>
                  <label>
                    Department
                    <select name="department" required>
                      <option value="Cardiology">Cardiology</option>
                      <option value="Dentist">Dentist</option>
                      <option value="Orthopedics">Orthopedics</option>
                      <option value="Pediatrics">Pediatrics</option>
                      <option value="General Medicine">General Medicine</option>
                    </select>
                  </label>
                </div>

                <label>
                  Status
                  <select name="status">
                    <option value="Confirmed">Confirmed</option>
                    <option value="Pending">Pending</option>
                    <option value="Completed">Completed</option>
                    <option value="Follow-up">Follow-up</option>
                  </select>
                </label>

                <button type="submit" class="primary-button">Schedule</button>
              </form>
            </div>
          </div>
        </section>

        <section id="billing" class="tab-panel">
          <div class="panel two-column compact-two-col">
            <div>
              <div class="panel-header compact">
                <h3>Billing</h3>
                <span class="badge warning" id="billingTotalBadge">$0</span>
              </div>
              <div id="billingList" class="card-list"></div>
            </div>

            <div class="form-panel">
              <h3>New invoice</h3>
              <form id="billingForm">
                <label>
                  Patient
                  <select id="billingPatient" name="patient" required></select>
                </label>

                <div class="field-row two-col">
                  <label>
                    Amount ($)
                    <input type="number" name="amount" min="0" step="0.01" required />
                  </label>
                  <label>
                    Due date
                    <input type="date" name="dueDate" required />
                  </label>
                </div>

                <label>
                  Service description
                  <input type="text" name="service" required />
                </label>

                <label>
                  Status
                  <select name="status">
                    <option value="Paid">Paid</option>
                    <option value="Pending">Pending</option>
                    <option value="Overdue">Overdue</option>
                  </select>
                </label>

                <button type="submit" class="primary-button">Create</button>
              </form>
            </div>
          </div>
        </section>

        <section id="inventory" class="tab-panel">
          <div class="panel two-column compact-two-col">
            <div>
              <div class="panel-header compact">
                <h3>Stock</h3>
                <span class="badge danger" id="inventoryAlertBadge">0 low stock</span>
              </div>
              <div id="inventoryList" class="card-list"></div>
            </div>

            <div class="form-panel">
              <h3>Add stock</h3>
              <form id="inventoryForm">
                <label>
                  Item name
                  <input type="text" name="name" required />
                </label>

                <div class="field-row two-col">
                  <label>
                    Category
                    <select name="category" required>
                      <option value="Pharmacy">Pharmacy</option>
                      <option value="Laboratory">Laboratory</option>
                      <option value="Surgical">Surgical</option>
                      <option value="General">General</option>
                    </select>
                  </label>
                  <label>
                    Quantity
                    <input type="number" name="quantity" min="0" required />
                  </label>
                </div>

                <div class="field-row two-col">
                  <label>
                    Unit cost
                    <input type="number" name="unitCost" min="0" step="0.01" required />
                  </label>
                  <label>
                    Reorder level
                    <input type="number" name="reorderLevel" min="0" required />
                  </label>
                </div>

                <button type="submit" class="primary-button">Add</button>
              </form>
            </div>
          </div>
        </section>

        <section id="staff" class="tab-panel">
          <div class="panel">
            <div class="panel-header">
              <h3>Staff registration requests</h3>
              <button id="refreshStaffRequests" class="action-button" type="button">Refresh</button>
            </div>
            <p id="staffRequestsMessage" class="form-message" role="status" aria-live="polite"></p>
            <div id="staffRequestsList" class="card-list"></div>
          </div>
        </section>
      </main>
    </div>

    <script src="app.js"></script>
  </body>
</html>
