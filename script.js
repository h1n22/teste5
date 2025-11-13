/* script.js
   Sistema de Estacionamento - versão melhorada
   Mantive JS puro, localStorage e adicionei:
   - timers em tempo real para veículos
   - modal estilizado para confirmar saída/comprovante
   - toasts, export CSV, busca e validações
*/

(() => {
  // Keys do localStorage
  const LS_VEHICLES = 'parking_vehicles_v1';
  const LS_HISTORY = 'parking_history_v1';

  // Estado
  let vehicles = []; // cada item: { id, vehicleName, plate, hourlyRate, entryISO }
  let history = [];  // cada item: { id, vehicleName, plate, hourlyRate, entryISO, exitISO, hours, price }

  // Timers
  let timerInterval = null;

  // Elementos DOM
  const vehicleForm = document.getElementById('vehicleForm');
  const vehicleTableBody = document.querySelector('#vehicleTable tbody');
  const historyTableBody = document.querySelector('#historyTable tbody');
  const emptyVehicles = document.getElementById('emptyVehicles');
  const emptyHistory = document.getElementById('emptyHistory');
  const searchInput = document.getElementById('searchInput');
  const exportHistoryBtn = document.getElementById('exportHistoryBtn');
  const clearHistoryBtn = document.getElementById('clearHistoryBtn');

  // Modal elements
  const exitModal = document.getElementById('exitModal');
  const exitModalBody = document.getElementById('exitModalBody');
  const confirmExitBtn = document.getElementById('confirmExitBtn');
  const cancelExitBtn = document.getElementById('cancelExitBtn');

  // Toast container
  const toastContainer = document.getElementById('toastContainer');

  // Theme toggle
  const themeToggle = document.getElementById('themeToggle');
  const themeKey = 'parking_theme_v1';

  // --- Utilidades ---
  function save() {
    localStorage.setItem(LS_VEHICLES, JSON.stringify(vehicles));
    localStorage.setItem(LS_HISTORY, JSON.stringify(history));
  }

  function load() {
    const rawV = JSON.parse(localStorage.getItem(LS_VEHICLES) || '[]');
    const rawH = JSON.parse(localStorage.getItem(LS_HISTORY) || '[]');
    // Garantir compatibilidade (datas em ISO)
    vehicles = rawV.map(v => ({ ...v }));
    history = rawH.map(h => ({ ...h }));
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function showToast(message, type = 'success', ms = 3500) {
    const div = document.createElement('div');
    div.className = `toast ${type}`;
    div.textContent = message;
    toastContainer.appendChild(div);
    setTimeout(() => {
      div.style.transform = 'translateY(8px)';
      div.style.opacity = '0';
      setTimeout(() => div.remove(), 300);
    }, ms);
  }

  function formatDateTime(iso) {
    const d = new Date(iso);
    return d.toLocaleString();
  }

  function msToHours(ms) {
    return ms / (1000 * 60 * 60);
  }

  function formatDuration(ms) {
    const totalSeconds = Math.floor(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
  }

  // Retorna preço com duas casas
  function calcPrice(hours, rate) {
    const price = hours * rate;
    return Math.round(price * 100) / 100;
  }

  // Validação básica de placa: aceita formatos comuns BR (simplificado)
  function cleanPlate(p) {
    return p.replace(/\s|-/g, '').toUpperCase();
  }

  function isDuplicatePlate(plate) {
    const p = cleanPlate(plate);
    return vehicles.some(v => cleanPlate(v.plate) === p);
  }

  // --- Renderização ---
  function renderVehicleTable(filter = '') {
    vehicleTableBody.innerHTML = '';
    const list = vehicles.filter(v => {
      const f = filter.trim().toLowerCase();
      if (!f) return true;
      return v.vehicleName.toLowerCase().includes(f) || v.plate.toLowerCase().includes(f);
    });

    if (list.length === 0) {
      emptyVehicles.style.display = 'block';
    } else {
      emptyVehicles.style.display = 'none';
    }

    list.forEach(v => {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      tdName.textContent = v.vehicleName;
      const tdPlate = document.createElement('td');
      tdPlate.textContent = v.plate;
      const tdEntry = document.createElement('td');
      tdEntry.textContent = formatDateTime(v.entryISO);
      const tdTime = document.createElement('td');
      tdTime.dataset.id = v.id;
      tdTime.textContent = computeTimeLabel(v);

      const tdActions = document.createElement('td');
      const btnExit = document.createElement('button');
      btnExit.className = 'btn primary';
      btnExit.textContent = 'Registrar Saída';
      btnExit.dataset.id = v.id;
      btnExit.addEventListener('click', () => openExitModal(v.id));
      tdActions.appendChild(btnExit);

      tr.appendChild(tdName);
      tr.appendChild(tdPlate);
      tr.appendChild(tdEntry);
      tr.appendChild(tdTime);
      tr.appendChild(tdActions);

      vehicleTableBody.appendChild(tr);
    });
  }

  function renderHistoryTable() {
    historyTableBody.innerHTML = '';
    if (history.length === 0) {
      emptyHistory.style.display = 'block';
    } else {
      emptyHistory.style.display = 'none';
    }

    history.slice().reverse().forEach(record => { // mostrar mais recente primeiro
      const tr = document.createElement('tr');
      const tdName = document.createElement('td'); tdName.textContent = record.vehicleName;
      const tdPlate = document.createElement('td'); tdPlate.textContent = record.plate;
      const tdHours = document.createElement('td'); tdHours.textContent = (record.hours).toFixed(2);
      const tdPrice = document.createElement('td'); tdPrice.textContent = `R$ ${record.price.toFixed(2)}`;
      const tdEntry = document.createElement('td'); tdEntry.textContent = formatDateTime(record.entryISO);
      const tdExit = document.createElement('td'); tdExit.textContent = formatDateTime(record.exitISO);

      tr.appendChild(tdName);
      tr.appendChild(tdPlate);
      tr.appendChild(tdHours);
      tr.appendChild(tdPrice);
      tr.appendChild(tdEntry);
      tr.appendChild(tdExit);

      historyTableBody.appendChild(tr);
    });
  }

  // Atualiza tempos em tela (timer)
  function tickTimers() {
    const now = Date.now();
    document.querySelectorAll('#vehicleTable tbody td[data-id]').forEach(td => {
      const id = td.dataset.id;
      const v = vehicles.find(x => x.id === id);
      if (!v) return;
      td.textContent = computeTimeLabel(v, now);
    });
  }

  function computeTimeLabel(v, now = Date.now()) {
    const entry = new Date(v.entryISO).getTime();
    const diff = now - entry;
    return `${formatDuration(diff)} (${msToHours(diff).toFixed(2)} h)`;
  }

  // --- Eventos e ações ---
  // Registrar novo veículo
  vehicleForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const vehicleName = vehicleForm.vehicleName.value.trim();
    const plate = vehicleForm.plate.value.trim();
    const hourlyRate = parseFloat(vehicleForm.hourlyRate.value);

    if (!vehicleName || !plate || Number.isNaN(hourlyRate)) {
      showToast('Preencha todos os campos corretamente.', 'warn');
      return;
    }

    if (isDuplicatePlate(plate)) {
      showToast('Já existe um veículo com esta placa estacionado.', 'error');
      return;
    }

    const newVehicle = {
      id: uid(),
      vehicleName,
      plate: plate.toUpperCase(),
      hourlyRate: Math.max(0, hourlyRate),
      entryISO: new Date().toISOString()
    };

    vehicles.push(newVehicle);
    save();
    renderVehicleTable(searchInput.value);
    vehicleForm.reset();
    showToast('Veículo registrado com sucesso.', 'success');
  });

  // Busca
  searchInput.addEventListener('input', () => renderVehicleTable(searchInput.value));

  // Exportar CSV do histórico
  exportHistoryBtn.addEventListener('click', () => {
    if (history.length === 0) {
      showToast('Histórico vazio — nada para exportar.', 'warn');
      return;
    }
    const header = ['Veículo','Placa','Horas','Valor (R$)','Entrada','Saída'];
    const rows = history.map(h => [
      `"${h.vehicleName.replace(/"/g,'""')}"`,
      `"${h.plate}"`,
      h.hours.toFixed(2),
      h.price.toFixed(2),
      `"${formatDateTime(h.entryISO)}"`,
      `"${formatDateTime(h.exitISO)}"`
    ]);
    const csv = [header.join(','), ...rows.map(r=>r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `historico_estacionamento_${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Histórico exportado (CSV).', 'info');
  });

  // Limpar histórico (com confirmação modal)
  clearHistoryBtn.addEventListener('click', () => {
    openConfirmModal({
      title: 'Limpar Histórico',
      message: 'Tem certeza de que deseja apagar todo o histórico? Essa ação não pode ser desfeita.',
      onConfirm() {
        history = [];
        save();
        renderHistoryTable();
        showToast('Histórico limpo.', 'success');
      }
    });
  });

  // --- Modal de saída ---
  let pendingExitId = null;

  function openExitModal(id) {
    const v = vehicles.find(x => x.id === id);
    if (!v) return;
    pendingExitId = id;
    const now = Date.now();
    const entry = new Date(v.entryISO).getTime();
    const diffMs = now - entry;
    const hoursDecimal = msToHours(diffMs);
    const price = calcPrice(hoursDecimal, v.hourlyRate);

    exitModalBody.innerHTML = `
      <p><strong>Veículo:</strong> ${v.vehicleName}</p>
      <p><strong>Placa:</strong> ${v.plate}</p>
      <p><strong>Entrada:</strong> ${formatDateTime(v.entryISO)}</p>
      <p><strong>Tempo decorrido:</strong> ${formatDuration(diffMs)} (${hoursDecimal.toFixed(4)} h)</p>
      <p><strong>Tarifa/hora:</strong> R$ ${v.hourlyRate.toFixed(2)}</p>
      <p style="margin-top:8px;font-size:1.05rem"><strong>Total a pagar:</strong> R$ ${price.toFixed(2)}</p>
      <small class="hint">O valor foi calculado com precisão por minuto. Você pode confirmar o pagamento para registrar a saída.</small>
    `;
    exitModal.setAttribute('aria-hidden', 'false');
  }

  confirmExitBtn.addEventListener('click', () => {
    if (!pendingExitId) return;
    const idx = vehicles.findIndex(v => v.id === pendingExitId);
    if (idx === -1) {
      closeExitModal();
      return;
    }
    const v = vehicles[idx];
    const exitISO = new Date().toISOString();
    const entryTime = new Date(v.entryISO).getTime();
    const diffMs = new Date(exitISO).getTime() - entryTime;
    const hoursDecimal = msToHours(diffMs);
    const price = calcPrice(hoursDecimal, v.hourlyRate);

    // mover para histórico
    const record = {
      id: uid(),
      vehicleName: v.vehicleName,
      plate: v.plate,
      hourlyRate: v.hourlyRate,
      entryISO: v.entryISO,
      exitISO,
      hours: hoursDecimal,
      price
    };
    history.push(record);

    // remover dos veículos
    vehicles.splice(idx, 1);
    save();
    renderVehicleTable(searchInput.value);
    renderHistoryTable();
    closeExitModal();
    showToast('Saída registrada. Pagamento confirmado.', 'success');
  });

  cancelExitBtn.addEventListener('click', () => {
    closeExitModal();
  });

  function closeExitModal() {
    pendingExitId = null;
    exitModal.setAttribute('aria-hidden', 'true');
    exitModalBody.innerHTML = '';
  }

  // --- Confirm modal (genérico simples) ---
  function openConfirmModal({ title = 'Confirmar', message = '', onConfirm = () => {} }) {
    // Reuse exitModal as a generic confirm for simplicity
    exitModalBody.innerHTML = `<p><strong>${title}</strong></p><p>${message}</p>`;
    exitModal.setAttribute('aria-hidden', 'false');

    // overwrite behavior of confirm/ cancel buttons temporarily
    function cleanup() {
      confirmExitBtn.removeEventListener('click', confirmHandler);
      cancelExitBtn.removeEventListener('click', cancelHandler);
      closeExitModal();
    }
    function confirmHandler() {
      try { onConfirm(); } catch (err) { console.error(err); }
      cleanup();
    }
    function cancelHandler() { cleanup(); }

    confirmExitBtn.addEventListener('click', confirmHandler);
    cancelExitBtn.addEventListener('click', cancelHandler);
  }

  // --- Inicialização ---
  function startTimers() {
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(tickTimers, 1000);
  }

  function initTheme() {
    const stored = localStorage.getItem(themeKey);
    if (stored === 'dark') {
      document.documentElement.style.setProperty('--card', '#0b1220');
      document.documentElement.style.setProperty('--bg', '#070812');
      document.documentElement.style.setProperty('--text', '#e6eef8');
      document.documentElement.style.setProperty('--muted', '#9aa4b2');
      themeToggle.checked = true;
    } else {
      // default (clear any overrides)
      document.documentElement.style.removeProperty('--card');
      document.documentElement.style.removeProperty('--bg');
      document.documentElement.style.removeProperty('--text');
      document.documentElement.style.removeProperty('--muted');
      themeToggle.checked = false;
    }
    themeToggle.addEventListener('change', () => {
      if (themeToggle.checked) {
        localStorage.setItem(themeKey, 'dark');
        initTheme(); // reapply
      } else {
        localStorage.setItem(themeKey, 'light');
        initTheme();
      }
    });
  }

  function bootstrap() {
    load();
    renderVehicleTable();
    renderHistoryTable();
    startTimers();
    initTheme();
  }

  // Inicializa
  bootstrap();

  // Final: expor poucas funções para depuração (opcional)
  window._parking = {
    vehicles, history
  };

})();
