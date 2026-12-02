'use strict';

const $ = (id) => document.getElementById(id);
const money = (value) => new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0
}).format(Number(value || 0));

const state = {
  token: sessionStorage.getItem('automarket_gestion_token') || '',
  user: null,
  vehicles: [],
  modules: {},
  section: 'vehicles',
  editingVehicleId: null,
  editingModuleId: null,
  toastTimeout: null
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function toast(message) {
  $('toast').textContent = message;
  $('toast').style.display = 'block';
  clearTimeout(state.toastTimeout);
  state.toastTimeout = setTimeout(() => {
    $('toast').style.display = 'none';
  }, 4000);
}

function saveToken(token) {
  state.token = token || '';
  if (state.token) {
    sessionStorage.setItem('automarket_gestion_token', state.token);
  } else {
    sessionStorage.removeItem('automarket_gestion_token');
  }
}

async function request(path, options = {}, retry = true) {
  const headers = { ...options.headers };

  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
    credentials: 'same-origin'
  });

  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    try {
      const refreshed = await request('/auth/refresh', { method: 'POST' }, false);
      if (refreshed.user?.rol !== 'ADMIN') {
        throw new Error('La cuenta no tiene permisos administrativos');
      }
      saveToken(refreshed.accessToken);
      return await request(path, options, false);
    } catch {
      showLogin();
      throw new Error('Tu sesión venció. Inicia sesión nuevamente.');
    }
  }

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || error.detail || `Error HTTP ${response.status}`);
  }

  if (response.status === 204) {
    return null;
  }

  return response.json();
}

function showLogin(message = '') {
  saveToken('');
  state.user = null;
  $('adminApp').hidden = true;
  $('vehicleOverlay').hidden = true;
  $('moduleOverlay').hidden = true;
  $('loginScreen').hidden = false;
  $('loginError').textContent = message;
}

function showAdmin(user) {
  state.user = user;
  $('loginScreen').hidden = true;
  $('adminApp').hidden = false;
  $('adminUser').textContent = user.nombre || user.correo || 'Administrador';
  selectSection('vehicles');
}

async function login(event) {
  event.preventDefault();
  const button = $('loginButton');
  button.disabled = true;
  $('loginError').textContent = '';

  try {
    const credentials = {
      correo: $('loginEmail').value.trim(),
      password: $('loginPassword').value
    };

    const response = await request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials)
    });

    if (response.user?.rol !== 'ADMIN') {
      await request('/auth/logout', { method: 'POST' }).catch(() => {});
      showLogin('Esta cuenta no tiene el rol ADMIN.');
      return;
    }

    saveToken(response.accessToken);
    $('loginPassword').value = '';
    showAdmin(response.user);
  } catch (error) {
    showLogin(error.message);
  } finally {
    button.disabled = false;
  }
}

async function restoreSession() {
  try {
    const auth = await request('/auth/refresh', { method: 'POST' }, false);
    if (auth.user?.rol !== 'ADMIN') {
      showLogin('Acceso reservado a administradores.');
      return;
    }
    saveToken(auth.accessToken);
    showAdmin(auth.user);
    return;
  } catch {
  }

  if (!state.token) {
    showLogin();
    return;
  }
  try {
    const user = await request('/auth/me', {}, false);
    if (user.rol !== 'ADMIN') {
      showLogin('Se requiere una cuenta de administrador.');
      return;
    }
    showAdmin(user);
  } catch {
    showLogin('Inicia sesión para continuar.');
  }
}

async function logout() {
  await request('/auth/logout', { method: 'POST' }).catch(() => {});
  localStorage.setItem('automarket:logout-event', String(Date.now()));
  showLogin();
}

const modules = {
  users: {
    title: 'Usuarios registrados', path: '/admin/usuarios', readOnly: true,
    description: 'Cuentas reales de AutoMarket. No se muestran contraseñas.',
    columns: [['nombre', 'NOMBRE'], ['correo', 'CORREO'], ['telefono', 'TELÉFONO'], ['rol', 'ROL']]
  },
  contacts: {
    title: 'Consultas', path: '/admin/contactos', readOnly: true,
    description: 'Mensajes recibidos por el microservicio de contacto.',
    columns: [['nombre', 'NOMBRE'], ['correo', 'CORREO'], ['comentario', 'MENSAJE'], ['creadoEn', 'FECHA']]
  },
  branches: {
    title: 'Sucursales', path: '/admin/sucursales',
    description: 'Cantidad real de vehículos asignados a cada sucursal.',
    columns: [['idSucursal', 'ID'], ['nombre', 'SUCURSAL'], ['ciudad', 'CIUDAD'], ['cantidadVehiculos', 'VEHÍCULOS'], ['disponibles', 'DISPONIBLES']],
    fields: [
      ['idSucursal', 'ID sucursal', 'number', true],
      ['nombre', 'Nombre', 'text', true],
      ['direccion', 'Dirección', 'text', true],
      ['ciudad', 'Ciudad', 'text', true],
      ['telefono', 'Teléfono', 'tel', false]
    ]
  },
  sellers: {
    title: 'Vendedores', path: '/admin/vendedores',
    description: 'Personal de ventas asociado a una sucursal.',
    columns: [['nombre', 'NOMBRE'], ['apellido', 'APELLIDO'], ['correo', 'CORREO'], ['idSucursal', 'SUCURSAL']],
    fields: [
      ['nombre', 'Nombre', 'text', true], ['apellido', 'Apellido', 'text', true],
      ['correo', 'Correo', 'email', true], ['telefono', 'Teléfono', 'tel', false],
      ['idSucursal', 'Sucursal', 'branches', true]
    ]
  },
  sales: {
    title: 'Ventas', path: '/admin/ventas',
    description: 'Registro de vehículos vendidos, comprador y vendedor.',
    columns: [['vehiculoId', 'VEHÍCULO'], ['usuarioId', 'COMPRADOR'], ['vendedorId', 'VENDEDOR'], ['precioFinal', 'PRECIO FINAL'], ['fecha', 'FECHA']],
    fields: [
      ['vehiculoId', 'Vehículo', 'vehicles', true], ['usuarioId', 'Usuario comprador', 'users', true],
      ['vendedorId', 'Vendedor', 'sellers', true], ['precioFinal', 'Precio final (CLP)', 'number', true]
    ]
  },
  reservations: {
    title: 'Reservas', path: '/admin/reservas',
    description: 'Reservas de vehículos y su fecha de vencimiento.',
    columns: [['vehiculoId', 'VEHÍCULO'], ['usuarioId', 'USUARIO'], ['venceEn', 'VENCE'], ['estado', 'ESTADO']],
    fields: [
      ['vehiculoId', 'Vehículo', 'vehicles', true], ['usuarioId', 'Usuario', 'users', true],
      ['venceEn', 'Vencimiento', 'datetime-local', true], ['estado', 'Estado', 'reservationState', true]
    ]
  }
};

function selectSection(section) {
  state.section = section;
  const vehicles = section === 'vehicles';
  for (const name of ['vehicles', 'users', 'contacts', 'branches', 'sellers', 'sales', 'reservations']) {
    $(`${name}Tab`).classList.toggle('active', name === section);
  }
  $('vehicleStats').hidden = !vehicles;
  $('vehiclesSection').hidden = !vehicles;
  $('moduleSection').hidden = vehicles;
  $('eyebrow').textContent = `PANEL DE GESTIÓN / ${vehicles ? 'VEHÍCULOS' : modules[section].title.toUpperCase()}`;
  $('pageTitle').textContent = vehicles ? 'Inventario de vehículos' : modules[section].title;
  if (vehicles) loadVehicles();
  else loadModule(section);
}

async function loadVehicles() {
  try {
    state.vehicles = await request('/vehiculos');
    const vehicles = state.vehicles;
    $('total').textContent = vehicles.length;
    $('disponibles').textContent = vehicles.filter(
      (vehicle) => (vehicle.estadoInventario || 'DISPONIBLE') === 'DISPONIBLE'
    ).length;
    $('reservados').textContent = vehicles.filter(
      (vehicle) => vehicle.estadoInventario === 'RESERVADO'
    ).length;
    $('vendidos').textContent = vehicles.filter(
      (vehicle) => vehicle.estadoInventario === 'VENDIDO'
    ).length;

    renderVehicles();
    $('connection').textContent = '● Conectado a Spring Boot';
    $('connection').classList.remove('off');
  } catch (error) {
    $('connection').textContent = '● Error de conexión';
    $('connection').classList.add('off');
    toast(error.message);
  }
}

function renderVehicles() {
  const search = $('vehicleSearch').value.trim().toLowerCase();
  const filter = $('vehicleState').value;
  const visible = state.vehicles.filter((vehicle) => {
    const text = `${vehicle.marca} ${vehicle.modelo} ${vehicle.vin || ''}`.toLowerCase();
    return text.includes(search) && (
      !filter || (vehicle.estadoInventario || 'DISPONIBLE') === filter
    );
  });

  $('vehicleRows').innerHTML = visible.map((vehicle) => {
    const inventoryStatus = vehicle.estadoInventario || 'DISPONIBLE';

    return `
      <tr>
        <td>
          <strong>${escapeHtml(vehicle.marca)} ${escapeHtml(vehicle.modelo)}</strong>
          <small>${escapeHtml(vehicle.anio)} · ${escapeHtml(vehicle.estado)} · ${escapeHtml(vehicle.tipoVehiculo || '—')}</small>
        </td>
        <td>${escapeHtml(vehicle.vin || 'Sin VIN')}</td>
        <td>${escapeHtml(vehicle.idSucursal == null ? '—' : `Sucursal ${vehicle.idSucursal}`)}</td>
        <td><strong>${money(vehicle.precio)}</strong></td>
        <td><span class="pill ${escapeHtml(inventoryStatus)}">${escapeHtml(inventoryStatus)}</span></td>
        <td>
          <button class="edit" type="button" data-action="edit" data-id="${escapeHtml(vehicle.id)}">Editar</button>
          <button class="delete" type="button" data-action="delete" data-id="${escapeHtml(vehicle.id)}">Eliminar</button>
        </td>
      </tr>
    `;
  }).join('') || '<tr><td colspan="6">No se encontraron vehículos.</td></tr>';

  $('vehicleCount').textContent = `Mostrando ${visible.length} de ${state.vehicles.length} vehículo(s)`;
}

async function openVehicleForm(vehicle = null) {
  try {
    const branches = await request("/admin/sucursales");
    $("vehicleBranch").innerHTML = '<option value="">Sin sucursal</option>' + branches.map((branch) =>
      `<option value="${Number(branch.idSucursal)}">${escapeHtml(branch.nombre)} (${Number(branch.idSucursal)})</option>`
    ).join("");
  } catch (error) { toast("No se pudieron cargar las sucursales: " + error.message); return; }
  state.editingVehicleId = vehicle?.id || null;
  $('vehicleForm').reset();
  $('vehiclePhotoPreview').innerHTML = (vehicle?.imagenes || []).map(url => `<img src="${escapeHtml(url)}" alt="Foto del vehículo" style="width:95px;height:75px;object-fit:cover;margin:4px;border-radius:5px">`).join('');
  $('vehicleModalTitle').textContent = vehicle ? 'Editar vehículo' : 'Nuevo vehículo';
  $('vehicleFormType').textContent = vehicle ? 'UPDATE' : 'CREATE';
  $('saveVehicle').textContent = vehicle ? 'Guardar cambios' : 'Crear vehículo';

  if (vehicle) {
    for (const field of $('vehicleForm').elements) {
      if (!field.name) continue;
      if (field.type === 'checkbox') {
        field.checked = Boolean(vehicle[field.name]);
      } else if (vehicle[field.name] != null) {
        field.value = vehicle[field.name];
      }
    }
  }

  $('vehicleOverlay').hidden = false;
  $('vehicleForm').elements.namedItem('marca').focus();
}

function closeVehicleForm() {
  $('vehicleOverlay').hidden = true;
}

function vehicleInput() {
  const form = $('vehicleForm');
  const data = Object.fromEntries(new FormData(form).entries());

  return {
    ...data,
    vin: (data.vin || '').trim() || null,
    anio: Number(data.anio),
    km: Number(data.km),
    precio: Number(data.precio),
    idSucursal: data.idSucursal ? Number(data.idSucursal) : null,
    destacado: form.elements.namedItem('destacado').checked,
    imagenes: state.editingVehicleId ? (state.vehicles.find(v => v.id === state.editingVehicleId)?.imagenes || []) : [],
    estadoInventario: data.estadoInventario || 'DISPONIBLE'
  };
}

async function saveVehicle(event) {
  event.preventDefault();
  const editingId = state.editingVehicleId;
  const path = editingId ? `/vehiculos/${encodeURIComponent(editingId)}` : '/vehiculos';

  try {
    const input = vehicleInput();
    const photos = Array.from($('vehiclePhotos').files || []);
    if (input.imagenes.length + photos.length > 5) throw new Error('Se permiten máximo 5 imágenes por vehículo.');
    for (const photo of photos) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type) || photo.size > 5 * 1024 * 1024) {
        throw new Error('Solo JPG, PNG o WebP de hasta 5 MB.');
      }
      const body = new FormData();
      body.append('archivo', photo);
      const result = await request('/imagenes', { method: 'POST', body });
      input.imagenes.push(result.url);
    }
    await request(path, {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify(input)
    });
    closeVehicleForm();
    toast(editingId ? 'Vehículo actualizado.' : 'Vehículo registrado.');
    await loadVehicles();
  } catch (error) {
    toast(error.message);
  }
}

async function vehicleAction(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const vehicle = state.vehicles.find((item) => item.id === button.dataset.id);
  if (!vehicle) return;

  if (button.dataset.action === 'edit') {
    openVehicleForm(vehicle);
    return;
  }

  if (!confirm(`¿Eliminar ${vehicle.marca} ${vehicle.modelo}?`)) return;

  try {
    await request(`/vehiculos/${encodeURIComponent(vehicle.id)}`, {
      method: 'DELETE'
    });
    toast('Vehículo eliminado.');
    await loadVehicles();
  } catch (error) {
    toast(error.message);
  }
}

async function loadModule(section = state.section) {
  const mod = modules[section];
  if (!mod) return;
  try {
    state.modules[section] = await request(mod.path);
    if (state.section === section) {
      $('moduleTitle').textContent = mod.title;
      $('moduleDescription').textContent = mod.description;
      $('newModule').hidden = Boolean(mod.readOnly);
      $('newModule').textContent = `+ Nuevo registro`;
      $('moduleSearch').value = '';
      renderModule();
    }
    $('connection').textContent = '● Conectado a Spring Boot';
    $('connection').classList.remove('off');
  } catch (error) {
    toast(error.message);
    $('connection').textContent = '● Error de conexión';
    $('connection').classList.add('off');
  }
}

function recordLabel(section, key, value) {
  if (value == null) return '—';
  if (section === 'sales' || section === 'reservations') {
    if (key === 'vehiculoId') {
      const v = state.vehicles.find((x) => x.id === value);
      return v ? `${v.marca} ${v.modelo} (${v.vin || v.id.slice(-6)})` : value;
    }
    if (key === 'usuarioId') {
      const u = (state.modules.users || []).find((x) => x.id === value);
      return u ? `${u.nombre} (${u.correo})` : value;
    }
    if (key === 'vendedorId') {
      const v = (state.modules.sellers || []).find((x) => x.id === value);
      return v ? `${v.nombre} ${v.apellido}` : value;
    }
  }
  if (key === 'fecha' || key === 'creadoEn' || key === 'venceEn') {
    return new Date(value).toLocaleString('es-CL');
  }
  if (key === 'precioFinal') return money(value);
  return String(value);
}

function renderModule() {
  const section = state.section;
  const mod = modules[section];
  if (!mod) return;
  const search = $('moduleSearch').value.trim().toLowerCase();
  const data = state.modules[section] || [];
  const visible = data.filter((row) => {
    const content = mod.columns.map(([key]) => recordLabel(section, key, row[key])).join(' ');
    return content.toLowerCase().includes(search);
  });
  $('moduleHead').innerHTML = mod.columns.map(([, label]) => `<th>${escapeHtml(label)}</th>`).join('') +
    (mod.readOnly ? '' : '<th>ACCIONES</th>');
  $('moduleRows').innerHTML = visible.map((record) => `<tr>` +
    mod.columns.map(([key]) => `<td>${escapeHtml(recordLabel(section, key, record[key]))}</td>`).join('') +
    (mod.readOnly ? '' : `<td><button class="edit" type="button" data-action="edit" data-id="${escapeHtml(record.id)}">Editar</button> ` +
      `<button class="delete" type="button" data-action="delete" data-id="${escapeHtml(record.id)}">Eliminar</button></td>`) +
    '</tr>').join('') || `<tr><td colspan="${mod.columns.length + (mod.readOnly ? 0 : 1)}">No hay registros.</td></tr>`;
  $('moduleCount').textContent = `Mostrando ${visible.length} de ${data.length} registro(s)`;
}

async function loadOptions(type) {
  if (type === 'reservationState') return [['ACTIVA', 'ACTIVA'], ['CANCELADA', 'CANCELADA'], ['FINALIZADA', 'FINALIZADA']];
  const paths = { branches: '/admin/sucursales', sellers: '/admin/vendedores', users: '/admin/usuarios', vehicles: '/vehiculos' };
  const records = await request(paths[type]);
  if (type === 'branches') return records.map((x) => [x.idSucursal, `${x.nombre} (${x.idSucursal})`]);
  if (type === 'sellers') return records.map((x) => [x.id, `${x.nombre} ${x.apellido} (Sucursal ${x.idSucursal})`]);
  if (type === 'users') return records.map((x) => [x.id, `${x.nombre} (${x.correo})`]);
  return records.map((x) => [x.id, `${x.marca} ${x.modelo} · ${x.vin || x.id.slice(-6)} · ${x.estadoInventario || 'DISPONIBLE'}`]);
}

async function openModuleForm(record = null) {
  const section = state.section;
  const mod = modules[section];
  if (mod.readOnly) return;
  state.editingModuleId = record?.id || null;
  $('moduleModalTitle').textContent = record ? `Editar ${mod.title.toLowerCase()}` : `Agregar a ${mod.title.toLowerCase()}`;
  $('moduleFormType').textContent = record ? 'UPDATE' : 'CREATE';
  $('saveModule').textContent = record ? 'Guardar cambios' : 'Registrar';
  $('moduleFields').innerHTML = '';
  try {
    for (const [name, label, type, required] of mod.fields) {
      const wrap = document.createElement('label');
      wrap.textContent = label;
      let control;
      if (['branches', 'vehicles', 'users', 'sellers', 'reservationState'].includes(type)) {
        control = document.createElement('select');
        const initial = document.createElement('option');
        initial.value = ''; initial.textContent = 'Seleccionar';
        control.appendChild(initial);
        for (const [id, name] of await loadOptions(type)) {
          const option = document.createElement('option');
          option.value = String(id); option.textContent = name;
          control.appendChild(option);
        }
      } else {
        control = document.createElement('input');
        control.type = type;
        if (type === 'number') { control.min = '1'; control.step = '1'; }
      }
      control.name = name;
      control.required = required;
      if (record && record[name] != null) {
        if (type === 'datetime-local') {
          const date = new Date(record[name]);
          const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
          control.value = local.toISOString().slice(0, 16);
        } else control.value = String(record[name]);
      } else if (type === 'reservationState') control.value = 'ACTIVA';
      if (record && (section === 'sales' || section === 'reservations') && ['vehiculoId', 'usuarioId'].includes(name)) {
        control.disabled = true;
      }
      if (record && section === 'branches' && name === 'idSucursal') control.readOnly = true;
      wrap.appendChild(control);
      $('moduleFields').appendChild(wrap);
    }
    $('moduleOverlay').hidden = false;
  } catch (error) { toast(error.message); }
}

function closeModuleForm() { $('moduleOverlay').hidden = true; }

async function saveModule(event) {
  event.preventDefault();
  const section = state.section;
  const mod = modules[section];
  const record = state.editingModuleId && (state.modules[section] || []).find((item) => item.id === state.editingModuleId);
  const values = Object.fromEntries(new FormData($('moduleForm')).entries());
  if (record) {
    for (const field of mod.fields) {
      if (field[0] in record && !(field[0] in values)) values[field[0]] = record[field[0]];
    }
  }
  for (const [name,, type] of mod.fields) {
    if (type === 'number' || type === 'branches') values[name] = Number(values[name]);
    if (type === 'datetime-local' && values[name]) values[name] = new Date(values[name]).toISOString();
  }
  const path = state.editingModuleId ? `${mod.path}/${encodeURIComponent(state.editingModuleId)}` : mod.path;
  try {
    await request(path, { method: state.editingModuleId ? 'PUT' : 'POST', body: JSON.stringify(values) });
    closeModuleForm();
    toast('Registro guardado correctamente.');
    await loadModule(section);
    if (section === 'sales' || section === 'reservations' || section === 'branches') await loadVehicles();
  } catch (error) { toast(error.message); }
}

async function moduleAction(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const mod = modules[state.section];
  if (!mod || mod.readOnly) return;
  const record = (state.modules[state.section] || []).find((x) => x.id === button.dataset.id);
  if (!record) return;
  if (button.dataset.action === 'edit') { await openModuleForm(record); return; }
  if (!confirm(`¿Eliminar este registro de ${mod.title.toLowerCase()}?`)) return;
  try {
    await request(`${mod.path}/${encodeURIComponent(record.id)}`, { method: 'DELETE' });
    toast('Registro eliminado.');
    await loadModule();
    if (['sales', 'reservations', 'branches'].includes(state.section)) await loadVehicles();
  } catch (error) { toast(error.message); }
}

function bindEvents() {
  $('loginForm').addEventListener('submit', login);
  $('logoutButton').addEventListener('click', logout);
  for (const name of ['vehicles', 'users', 'contacts', 'branches', 'sellers', 'sales', 'reservations']) {
    $(`${name}Tab`).addEventListener('click', () => selectSection(name));
  }
  $('refreshVehicles').addEventListener('click', loadVehicles);
  $('vehicleSearch').addEventListener('input', renderVehicles);
  $('vehicleState').addEventListener('change', renderVehicles);
  $('newVehicle').addEventListener('click', () => openVehicleForm());
  $('vehicleRows').addEventListener('click', vehicleAction);
  $('vehicleForm').addEventListener('submit', saveVehicle);
  $('closeVehicle').addEventListener('click', closeVehicleForm);
  $('cancelVehicle').addEventListener('click', closeVehicleForm);
  $('vehicleOverlay').addEventListener('click', (event) => {
    if (event.target === $('vehicleOverlay')) closeVehicleForm();
  });
  $('refreshModule').addEventListener('click', () => loadModule());
  $('moduleSearch').addEventListener('input', renderModule);
  $('newModule').addEventListener('click', () => openModuleForm());
  $('moduleRows').addEventListener('click', moduleAction);
  $('moduleForm').addEventListener('submit', saveModule);
  $('closeModule').addEventListener('click', closeModuleForm);
  $('cancelModule').addEventListener('click', closeModuleForm);
  $('moduleOverlay').addEventListener('click', (event) => {
    if (event.target === $('moduleOverlay')) closeModuleForm();
  });
}

bindEvents();
restoreSession();

$('vehiclePhotos').addEventListener('change', (event) => {
  const files = Array.from(event.target.files || []);
  if (files.length > 5) { toast('Máximo 5 imágenes.'); event.target.value = ''; return; }
  const previews = files.map(file => {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(file);
    img.alt = 'Fotografía seleccionada';
    img.style.cssText = 'width:95px;height:75px;object-fit:cover;border-radius:5px';
    img.addEventListener('load', () => URL.revokeObjectURL(img.src), { once: true });
    return img;
  });
  $('vehiclePhotoPreview').replaceChildren(...previews);
});
