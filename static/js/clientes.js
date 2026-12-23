/**
 * SunQuote — Clientes Module
 */

let stateClientes = {
    data: [],
    page: 1,
    limit: 10,
    buscar: ''
};

let currentArchivos = [];
let colombiaTerritoriosPromise = null;

// El modal solo escribe en la base de datos al pulsar "Guardar Cliente". Estos
// dos estados permiten (1) persistir los adjuntos en cuanto se suben y (2) que
// cerrar el modal o irse al dimensionamiento guarde lo pendiente en vez de
// descartarlo en silencio.
let clienteModalId = null;
let clienteFormSucio = false;

function cargarTerritoriosColombia() {
    if (!colombiaTerritoriosPromise) {
        colombiaTerritoriosPromise = fetch('/static/data/colombia-territorios.json').then(r => {
            if (!r.ok) throw new Error('No se pudo cargar el catálogo territorial');
            return r.json();
        });
    }
    return colombiaTerritoriosPromise;
}

async function initSelectoresUbicacion(cliente = {}) {
    const departamento = document.getElementById('inp-departamento');
    const municipio = document.getElementById('inp-municipio');
    if (!departamento || !municipio) return;
    try {
        const territorios = await cargarTerritoriosColombia();
        departamento.innerHTML = '<option value="">Selecciona un departamento</option>' +
            territorios.map(t => `<option value="${t.departamento}" ${t.departamento === (cliente.departamento || '') ? 'selected' : ''}>${t.departamento}</option>`).join('');
        const cargarMunicipios = (nombre, seleccionado = '') => {
            const territorio = territorios.find(t => t.departamento === nombre);
            municipio.disabled = !territorio;
            municipio.innerHTML = territorio
                ? '<option value="">Selecciona un municipio</option>' + territorio.ciudades.map(m => `<option value="${m}" ${m === seleccionado ? 'selected' : ''}>${m}</option>`).join('')
                : '<option value="">Selecciona primero un departamento</option>';
            document.getElementById('inp-ciudad').value = seleccionado || '';
        };
        cargarMunicipios(departamento.value, cliente.municipio || cliente.ciudad || '');
        departamento.onchange = () => {
            cargarMunicipios(departamento.value);
            document.getElementById('inp-hsp').value = '';
            document.getElementById('hsp-status').textContent = 'Selecciona un municipio para calcular la HSP';
        };
        municipio.onchange = calcularHspUbicacion;
    } catch (error) {
        showToast(error.message, 'error');
    }
}

async function calcularHspUbicacion() {
    const departamento = document.getElementById('inp-departamento')?.value;
    const municipio = document.getElementById('inp-municipio')?.value;
    const hsp = document.getElementById('inp-hsp');
    const status = document.getElementById('hsp-status');
    if (!departamento || !municipio || !hsp) return;
    document.getElementById('inp-ciudad').value = municipio;
    hsp.value = '';
    status.textContent = 'Calculando HSP con IA…';
    try {
        const result = await API.post('/cotizaciones/calcular-hsp', { departamento, municipio });
        hsp.value = Number(result.hsp).toFixed(2);
        status.textContent = `${result.fuente}: ${result.detalle || 'valor estimado para la ubicación'}`;
    } catch (error) {
        status.textContent = 'No se pudo calcular la HSP automáticamente';
        showToast(error.message, 'error');
    }
}

async function renderClientes() {
    const content = document.getElementById('app-content');
    content.innerHTML = `
        <div class="flex flex-col w-full p-4 lg:p-12 gap-8 fade-in max-w-7xl mx-auto">
            <div class="flex flex-col md:flex-row justify-between items-start md:items-end gap-6">
                <div class="flex flex-col gap-3">
                    <span class="font-label-bold text-label-bold text-primary tracking-widest uppercase">Base de Datos</span>
                    <h1 class="font-display-lg text-display-lg text-on-surface">Gestión de Clientes</h1>
                </div>
                <button onclick="openClienteModal()" class="sq-btn sq-btn-primary">
                    <span class="material-symbols-outlined">person_add</span> NUEVO CLIENTE
                </button>
            </div>

            <div class="bg-surface-container-low p-4 lg:p-6 rounded-xl flex items-center">
                <div class="relative w-full md:w-96">
                    <span class="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant">search</span>
                    <input type="text" id="buscar-cliente" class="sq-input pl-12" placeholder="Buscar por nombre, NIT, ciudad..." value="${stateClientes.buscar}">
                </div>
            </div>

            <div class="sq-card p-0 overflow-hidden" id="clientes-table-container">
                <div class="p-16 flex justify-center"><div class="sq-spinner"></div></div>
            </div>
        </div>
    `;

    document.getElementById('buscar-cliente').addEventListener('input', (e) => {
        stateClientes.buscar = e.target.value;
        stateClientes.page = 1;
        fetchClientesDebounced();
    });

    await fetchClientes();
}

let timeoutClientes = null;
function fetchClientesDebounced() {
    clearTimeout(timeoutClientes);
    timeoutClientes = setTimeout(fetchClientes, 400);
}

async function fetchClientes() {
    const container = document.getElementById('clientes-table-container');
    // La tabla puede no existir: el guardado automático del modal ocurre también
    // desde otras vistas (p. ej. al irse al dimensionamiento), y escribir sobre un
    // container nulo cortaba la función con un error en consola.
    if (!container) return;
    try {
        const res = await API.get(`/clientes?page=${stateClientes.page}&limit=${stateClientes.limit}&buscar=${encodeURIComponent(stateClientes.buscar)}`);
        stateClientes.data = res.data;
        
        if (res.data.length === 0) {
            container.innerHTML = `<div class="p-12 text-center text-on-surface-variant">No se encontraron clientes.</div>`;
            return;
        }

        const html = `
            <div class="overflow-x-auto">
                <table class="sq-table">
                    <thead>
                        <tr>
                            <th>Cliente / Empresa</th>
                            <th>Contacto</th>
                            <th>Ubicación</th>
                            <th>Tarifa / Operador</th>
                            <th>Perfil Energético</th>
                            <th class="text-right">Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${res.data.map(c => `
                            <tr>
                                <td>
                                    <div class="flex items-center gap-3">
                                        <div class="w-10 h-10 rounded bg-surface-container-high flex items-center justify-center text-primary font-headline-md text-[14px]">
                                            ${getInitials(c.nombre)}
                                        </div>
                                        <div class="flex flex-col">
                                            <span class="font-label-bold text-on-surface">${c.nombre}</span>
                                            <span class="text-label-sm text-on-surface-variant">${c.cedula_nit || '-'}</span>
                                        </div>
                                    </div>
                                </td>
                                <td>
                                    <div class="flex flex-col">
                                        <span class="text-on-surface text-sm">${c.telefono || '-'}</span>
                                        <span class="text-on-surface-variant text-sm">${c.correo || '-'}</span>
                                    </div>
                                </td>
                                <td>${c.ciudad || '-'}</td>
                                <td>
                                    <div class="flex flex-col">
                                        <span class="text-on-surface">${c.tipo_tarifa}</span>
                                        <span class="text-on-surface-variant text-sm">${c.operador_red || '-'}</span>
                                    </div>
                                </td>
                                <td>
                                    <div class="flex flex-col">
                                        <span class="text-primary font-bold">${formatNumber(c.consumo_mensual_kwh)} kWh/mes</span>
                                        <span class="text-on-surface-variant text-sm">${formatCurrency(c.costo_kwh)} / kWh</span>
                                    </div>
                                </td>
                                <td class="text-right">
                                    <div class="flex justify-end gap-2">
                                        <button onclick="crearCotizacionDesdeCliente(${c.id})" class="p-2 hover:bg-surface-container-high rounded-lg text-primary transition-colors" title="Nueva Cotización">
                                            <span class="material-symbols-outlined">calculate</span>
                                        </button>
                                        <button onclick="openClienteModal(${c.id})" class="p-2 hover:bg-surface-container-high rounded-lg text-on-surface-variant hover:text-white transition-colors" title="Editar">
                                            <span class="material-symbols-outlined">edit</span>
                                        </button>
                                        <button onclick="eliminarCliente(${c.id})" class="p-2 hover:bg-surface-container-high rounded-lg text-on-surface-variant hover:text-error transition-colors" title="Eliminar">
                                            <span class="material-symbols-outlined">delete</span>
                                        </button>
                                    </div>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
            <!-- Pagination -->
            <div class="px-6 py-4 bg-surface-container-high/50 flex items-center justify-between border-t border-outline-variant">
                <span class="text-label-sm text-on-surface-variant">Mostrando ${res.data.length} de ${res.total}</span>
                <div class="flex gap-2">
                    <button onclick="changePage(-1)" class="sq-btn sq-btn-secondary sq-btn-sm" ${stateClientes.page === 1 ? 'disabled' : ''}>Anterior</button>
                    <button onclick="changePage(1)" class="sq-btn sq-btn-secondary sq-btn-sm" ${res.data.length < res.limit ? 'disabled' : ''}>Siguiente</button>
                </div>
            </div>
        `;
        container.innerHTML = html;
    } catch (error) {
        container.innerHTML = `<div class="p-8 text-error text-center">Error: ${error.message}</div>`;
    }
}

function changePage(delta) {
    stateClientes.page += delta;
    fetchClientes();
}

let currentClienteStep = 1;
let currentTipoSistema = 'on_grid';
let currentFuentePerfil = 'manual';

async function openClienteModal(id = null) {
    let c = {
        nombre: '', cedula_nit: '', direccion: '', telefono: '', correo: '',
        ciudad: '', departamento: '', municipio: '', operador_red: '', tipo_tarifa: 'Residencial',
        consumo_mensual_kwh: 0, costo_kwh: 0, hsp: 4.2, cargas_especiales_kwh_dia: 0,
        historial_consumo: [], archivos_json: []
    };

    if (id) {
        try {
            c = await API.get(`/clientes/${id}`);
        } catch (e) {
            showToast('Error cargando cliente', 'error');
            return;
        }
    }
    currentArchivos = Array.isArray(c.archivos_json) ? c.archivos_json : [];

    // Restaurar tipo de sistema y fuente del perfil desde cargas_offgrid_json si existen
    const cargasData = c.cargas_offgrid_json || {};
    currentClienteStep = 1;
    currentTipoSistema = cargasData.tipo_sistema || (cargasData.activo ? 'off_grid' : 'on_grid');
    currentFuentePerfil = cargasData.fuente_perfil || (cargasData.activo ? 'cargas' : 'manual');

    const modalHtml = `
        <div class="p-6 lg:p-8 fade-in">
            <div class="sq-modal-header !mb-4">
                <div>
                    <h2 class="font-headline-md text-headline-md text-on-surface leading-tight">${id ? 'Editar' : 'Nuevo'} Cliente</h2>
                    <p class="text-xs text-on-surface-variant mt-1">Los campos marcados con * son obligatorios.</p>
                </div>
                <button type="button" class="sq-modal-close" onclick="cerrarClienteModal()" title="Cerrar" aria-label="Cerrar la ventana del cliente">
                    <span class="material-symbols-outlined">close</span>
                </button>
            </div>

            <!-- Stepper 2 pasos -->
            <div class="flex items-center gap-2 mb-6 bg-surface-container-low p-1.5 rounded-xl border border-outline-variant/20" id="cliente-stepper">
                <button type="button" id="cli-step-btn-1" onclick="goToClienteStep(1)" class="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-label-bold transition-all bg-primary text-on-primary shadow-sm">
                    <span class="w-5 h-5 rounded-full bg-on-primary/15 flex items-center justify-center text-[11px] font-bold">1</span>
                    <span>Datos Básicos y Documentos</span>
                </button>
                <span class="material-symbols-outlined text-on-surface-variant/40 text-[18px]">chevron_right</span>
                <button type="button" id="cli-step-btn-2" onclick="goToClienteStep(2)" class="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-label-bold transition-all text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high">
                    <span class="w-5 h-5 rounded-full bg-surface-container-high flex items-center justify-center text-[11px] font-bold">2</span>
                    <span>Perfil Energético</span>
                </button>
            </div>

            <!-- novalidate: sin él el navegador bloquea el submit en silencio cuando el
                 campo inválido está en un paso oculto. -->
            <form id="cliente-form" novalidate onsubmit="saveCliente(event, ${id})">

                <!-- ═══════════════ PASO 1: DATOS BÁSICOS + ARCHIVOS ADJUNTOS ═══════════════ -->
                <div id="cli-step-1" class="space-y-6">
                    <div class="grid grid-cols-1 md:grid-cols-3 gap-x-5 gap-y-4">
                        <div class="md:col-span-3 sq-fieldset-title">Identificación del cliente</div>
                        <div class="md:col-span-2">
                            <label class="sq-label">Nombre / Razón Social *</label>
                            <input type="text" name="nombre" class="sq-input" required value="${c.nombre}">
                        </div>
                        <div>
                            <label class="sq-label">Cédula / NIT</label>
                            <input type="text" name="cedula_nit" class="sq-input" value="${c.cedula_nit}">
                        </div>
                        <div>
                            <label class="sq-label">Teléfono</label>
                            <input type="text" name="telefono" class="sq-input" value="${c.telefono}">
                        </div>
                        <div class="md:col-span-2">
                            <label class="sq-label">Correo</label>
                            <input type="email" name="correo" class="sq-input" value="${c.correo}">
                        </div>

                        <div class="md:col-span-3 sq-fieldset-title mt-1">Ubicación</div>
                        <div>
                            <label class="sq-label">Departamento *</label>
                            <select id="inp-departamento" name="departamento" class="sq-input" required>
                                <option value="">Cargando departamentos…</option>
                            </select>
                        </div>
                        <div class="md:col-span-2">
                            <label class="sq-label">Municipio *</label>
                            <select id="inp-municipio" name="municipio" class="sq-input" required disabled>
                                <option value="">Selecciona primero un departamento</option>
                            </select>
                            <input type="hidden" id="inp-ciudad" name="ciudad" value="${c.municipio || c.ciudad || ''}">
                        </div>
                        <div class="md:col-span-3">
                            <label class="sq-label">Dirección</label>
                            <input type="text" name="direccion" class="sq-input" value="${c.direccion}">
                        </div>
                    </div>

                    <!-- Archivos Adjuntos fusionados en Paso 1 -->
                    <div class="pt-4 border-t border-outline-variant/20 space-y-3">
                        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                                <div class="sq-fieldset-title !mb-0">Archivos adjuntos del cliente</div>
                                <p class="text-xs text-on-surface-variant">Fotos del sitio, recibos, planos o documentos soporte.</p>
                            </div>
                            <div>
                                <input type="file" multiple class="hidden" id="cli-archivos-input" onchange="uploadClientFiles(this)">
                                <button type="button" class="sq-btn sq-btn-secondary sq-btn-sm" onclick="document.getElementById('cli-archivos-input').click()">
                                    <span class="material-symbols-outlined text-[18px]">upload_file</span> Subir Archivos
                                </button>
                            </div>
                        </div>
                        <div id="cli-archivos-list" class="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <!-- Archivos irán aquí -->
                        </div>
                        ${id ? '' : '<p class="text-[11px] text-amber-400">Si subes archivos ahora, se asociarán al pulsar "Guardar Cliente".</p>'}
                    </div>
                </div>

                <!-- ═══════════════ PASO 2: PERFIL ENERGÉTICO ═══════════════ -->
                <div id="cli-step-2" class="hidden space-y-6">

                    <!-- 2.1 Tipo de Sistema -->
                    <div>
                        <div class="sq-fieldset-title mb-3">1. ¿Qué tipo de sistema necesita el cliente?</div>
                        <div class="grid grid-cols-1 md:grid-cols-3 gap-3" id="cli-tipo-sistema-cards">
                            <button type="button" onclick="selectTipoSistema('on_grid')" data-tipo="on_grid" class="cli-tipo-card text-left p-4 rounded-xl border transition-all bg-surface-container-low border-outline-variant/25 hover:border-primary/50">
                                <div class="flex items-center gap-2.5 mb-1">
                                    <span class="material-symbols-outlined text-primary text-[22px]">wb_sunny</span>
                                    <span class="font-label-bold text-sm text-on-surface">On-Grid</span>
                                </div>
                                <p class="text-xs text-on-surface-variant leading-snug">Conectado a la red eléctrica, sin baterías.</p>
                            </button>
                            <button type="button" onclick="selectTipoSistema('on_grid_baterias')" data-tipo="on_grid_baterias" class="cli-tipo-card text-left p-4 rounded-xl border transition-all bg-surface-container-low border-outline-variant/25 hover:border-primary/50">
                                <div class="flex items-center gap-2.5 mb-1">
                                    <span class="material-symbols-outlined text-primary text-[22px]">battery_horiz_075</span>
                                    <span class="font-label-bold text-sm text-on-surface">On-Grid con Baterías</span>
                                </div>
                                <p class="text-xs text-on-surface-variant leading-snug">Híbrido conectado a red + respaldo en baterías.</p>
                            </button>
                            <button type="button" onclick="selectTipoSistema('off_grid')" data-tipo="off_grid" class="cli-tipo-card text-left p-4 rounded-xl border transition-all bg-surface-container-low border-outline-variant/25 hover:border-primary/50">
                                <div class="flex items-center gap-2.5 mb-1">
                                    <span class="material-symbols-outlined text-primary text-[22px]">battery_charging_full</span>
                                    <span class="font-label-bold text-sm text-on-surface">Off-Grid</span>
                                </div>
                                <p class="text-xs text-on-surface-variant leading-snug">Sistema autónomo aislado con banco de baterías.</p>
                            </button>
                        </div>
                    </div>

                    <!-- 2.2 Fuente del Perfil Energético -->
                    <div>
                        <div class="sq-fieldset-title mb-3">2. ¿Cómo deseas definir el consumo energético?</div>
                        <div class="grid grid-cols-2 lg:grid-cols-4 gap-2.5" id="cli-fuente-cards">
                            <button type="button" onclick="selectFuentePerfil('recibo')" data-fuente="recibo" class="cli-fuente-card text-left p-3 rounded-xl border transition-all bg-surface-container-low border-outline-variant/25 hover:border-primary/50">
                                <div class="flex items-center gap-2 mb-1">
                                    <span class="material-symbols-outlined text-primary text-[18px]">receipt_long</span>
                                    <span class="font-label-bold text-xs text-on-surface">Recibo de Energía</span>
                                </div>
                                <p class="text-[11px] text-on-surface-variant">Leer PDF o foto de factura</p>
                            </button>
                            <button type="button" onclick="selectFuentePerfil('analizador')" data-fuente="analizador" class="cli-fuente-card text-left p-3 rounded-xl border transition-all bg-surface-container-low border-outline-variant/25 hover:border-primary/50">
                                <div class="flex items-center gap-2 mb-1">
                                    <span class="material-symbols-outlined text-primary text-[18px]">analytics</span>
                                    <span class="font-label-bold text-xs text-on-surface">Analizador (Excel)</span>
                                </div>
                                <p class="text-[11px] text-on-surface-variant">Importar perfil horario</p>
                            </button>
                            <button type="button" onclick="selectFuentePerfil('manual')" data-fuente="manual" class="cli-fuente-card text-left p-3 rounded-xl border transition-all bg-surface-container-low border-outline-variant/25 hover:border-primary/50">
                                <div class="flex items-center gap-2 mb-1">
                                    <span class="material-symbols-outlined text-primary text-[18px]">edit_note</span>
                                    <span class="font-label-bold text-xs text-on-surface">Ingreso Manual</span>
                                </div>
                                <p class="text-[11px] text-on-surface-variant">kWh promedio o mes a mes</p>
                            </button>
                            <button type="button" onclick="selectFuentePerfil('cargas')" data-fuente="cargas" class="cli-fuente-card text-left p-3 rounded-xl border transition-all bg-surface-container-low border-outline-variant/25 hover:border-primary/50">
                                <div class="flex items-center gap-2 mb-1">
                                    <span class="material-symbols-outlined text-primary text-[18px]">electrical_services</span>
                                    <span class="font-label-bold text-xs text-on-surface">Lista de Equipos</span>
                                </div>
                                <p class="text-[11px] text-on-surface-variant">Calcular cargas Off-Grid</p>
                            </button>
                        </div>
                    </div>

                    <!-- 2.3 Panel dinámico según fuente -->
                    <div class="space-y-4">
                        <!-- Fuente: Recibo de Energía -->
                        <div id="fuente-panel-recibo" class="hidden bg-primary-container/10 border border-primary/30 rounded-xl p-5 space-y-4">
                            <div class="flex items-start gap-3">
                                <span class="material-symbols-outlined text-primary">receipt_long</span>
                                <div>
                                    <h3 class="font-label-bold text-on-surface">Lectura automática de recibo</h3>
                                    <p class="text-xs text-on-surface-variant mt-1">Carga un recibo en PDF o imagen (JPG/PNG) y pulsa <strong>Leer Recibo</strong> para extraer consumo mensual, historial y tarifa.</p>
                                </div>
                            </div>
                            ${id ? `
                            <div class="flex flex-wrap gap-2.5 items-center">
                                <input type="file" id="recibo-energetico-input" class="hidden" accept="application/pdf,.pdf,image/jpeg,image/png,.jpg,.jpeg,.png">
                                <button type="button" class="sq-btn sq-btn-secondary sq-btn-sm whitespace-nowrap" onclick="document.getElementById('recibo-energetico-input').click()">
                                    <span class="material-symbols-outlined text-[18px]">upload_file</span> Seleccionar recibo
                                </button>
                                <button type="button" id="btn-leer-recibo" onclick="leerReciboEnergetico()" disabled class="sq-btn sq-btn-primary sq-btn-sm whitespace-nowrap opacity-50 cursor-not-allowed">
                                    <span class="material-symbols-outlined text-[18px]">document_scanner</span> Leer Recibo
                                </button>
                                <button type="button" class="sq-btn sq-btn-ghost sq-btn-sm whitespace-nowrap text-on-surface-variant hover:text-error" onclick="borrarPerfilEnergetico()">
                                    <span class="material-symbols-outlined text-[18px]">delete</span> Borrar lectura
                                </button>
                                <span id="recibo-energetico-file-name" class="text-xs text-on-surface-variant ml-1">Ningún recibo seleccionado</span>
                            </div>
                            ` : `
                            <p class="text-xs text-amber-400">Guarda primero el cliente para poder analizar el recibo en el servidor.</p>
                            `}
                        </div>

                        <!-- Fuente: Analizador Excel -->
                        <div id="fuente-panel-analizador" class="hidden bg-primary-container/10 border border-primary/30 rounded-xl p-5 space-y-4">
                            <div class="flex items-start gap-3">
                                <span class="material-symbols-outlined text-primary">analytics</span>
                                <div>
                                    <h3 class="font-label-bold text-on-surface">Importar perfil del analizador</h3>
                                    <p class="text-xs text-on-surface-variant mt-1">Sube un Excel o CSV horario para calcular la demanda, el consumo mensual estimado y el perfil horario del cliente.</p>
                                </div>
                            </div>
                            ${id ? `
                            <div class="flex flex-wrap gap-3 items-center">
                                <input type="file" id="perfil-energetico-input" class="hidden" accept=".xlsx,.xls,.csv">
                                <button type="button" class="sq-btn sq-btn-primary sq-btn-sm whitespace-nowrap" onclick="document.getElementById('perfil-energetico-input').click()">
                                    <span class="material-symbols-outlined text-[18px]">upload_file</span> Seleccionar Excel / CSV
                                </button>
                                <span id="perfil-energetico-file-name" class="text-xs text-on-surface-variant">Ningún archivo seleccionado</span>
                            </div>
                            ` : `
                            <p class="text-xs text-amber-400">Guarda primero el cliente para poder asociar el archivo Excel a su perfil energético.</p>
                            `}
                        </div>

                        <!-- Resumen compartido de Recibo / Analizador -->
                        <div id="perfil-energetico-summary" class="hidden"></div>

                        <!-- Fuente: Consumo Manual / Historial (visible en 'manual' y también tras leer 'recibo' o 'analizador' para ajustar) -->
                        <div id="fuente-panel-manual" class="bg-surface-container-high p-5 rounded-xl space-y-4">
                            <div class="flex flex-wrap justify-between items-center gap-2">
                                <label class="sq-label !mb-0">Consumo Promedio Mensual (kWh)</label>
                                <button type="button" id="btn-toggle-historial" class="sq-btn sq-btn-ghost sq-btn-sm" onclick="toggleHistorial()">
                                    Ingresar Historial (Mes a Mes)
                                </button>
                            </div>
                            <input type="number" step="any" name="consumo_mensual_kwh" id="inp-consumo" oninput="actualizarAvisoPromedio()" class="sq-input text-lg font-bold text-primary" value="${c.consumo_mensual_kwh}">
                            
                            <div id="historial-grid" class="hidden grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-x-4 gap-y-3 pt-4 border-t border-outline-variant">
                                ${Array(12).fill(0).map((_,i) => `
                                    <div>
                                        <label class="text-[10px] text-on-surface-variant uppercase ml-1 h-historial-label" data-indice="${i}">Mes ${i+1}</label>
                                        <input type="number" step="any" class="sq-input h-historial" oninput="actualizarAvisoPromedio()" placeholder="kWh" value="${c.historial_consumo[i] || ''}">
                                    </div>
                                `).join('')}
                                <div id="historial-aviso" class="col-span-full text-xs text-on-surface-variant"></div>
                                <div class="col-span-full flex justify-end mt-2">
                                    <button type="button" class="sq-btn sq-btn-secondary sq-btn-sm" onclick="calcularPromedio()">Calcular Promedio</button>
                                </div>
                            </div>
                        </div>

                        <!-- Fuente: Cargas Off-Grid -->
                        <div id="fuente-panel-cargas" class="hidden bg-surface-container-high p-5 rounded-xl">
                            <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                <div class="flex items-start gap-3">
                                    <span class="material-symbols-outlined text-primary">battery_charging_full</span>
                                    <div>
                                        <h3 class="font-label-bold text-on-surface">Cargas del sistema</h3>
                                        <p class="text-xs text-on-surface-variant mt-1">Agrega cada equipo con su potencia y horas de uso día/noche para calcular el consumo, banco de baterías e inversor.</p>
                                    </div>
                                </div>
                                <button type="button" class="sq-btn sq-btn-secondary sq-btn-sm whitespace-nowrap" onclick="agregarCargaOffgrid()">
                                    <span class="material-symbols-outlined text-[18px]">add</span> Agregar equipo
                                </button>
                            </div>
                            <div class="mt-4 overflow-x-auto">
                                <table class="sq-table sq-table-compact" id="offgrid-table">
                                    <thead>
                                        <tr>
                                            <th>Equipo</th>
                                            <th>Cant.</th>
                                            <th>Potencia (W)</th>
                                            <th>Horas día</th>
                                            <th>Horas noche</th>
                                            <th>kWh/día</th>
                                            <th title="Marcado: puede estar encendido al mismo tiempo que los demás equipos marcados">Simult.</th>
                                            <th></th>
                                        </tr>
                                    </thead>
                                    <tbody id="offgrid-rows"></tbody>
                                </table>
                            </div>
                            <p id="offgrid-empty" class="text-sm text-on-surface-variant py-3">Aún no hay equipos en la lista.</p>

                            <div class="grid grid-cols-2 md:grid-cols-5 gap-3 mt-4 pt-4 border-t border-outline-variant/60">
                                <div>
                                    <label class="sq-label text-[11px]">Voltaje banco (V)</label>
                                    <input type="number" min="1" step="any" id="offgrid-voltaje" class="sq-input sq-input-compact" value="48" oninput="recalcularCargasOffgrid()">
                                </div>
                                <div>
                                    <label class="sq-label text-[11px]">Días autonomía</label>
                                    <input type="number" min="1" step="1" id="offgrid-autonomia" class="sq-input sq-input-compact" value="1" oninput="recalcularCargasOffgrid()">
                                </div>
                                <div>
                                    <label class="sq-label text-[11px]">Descarga máx. (%)</label>
                                    <input type="number" min="10" max="100" step="any" id="offgrid-dod" class="sq-input sq-input-compact" value="80" oninput="recalcularCargasOffgrid()">
                                </div>
                                <div>
                                    <label class="sq-label text-[11px]">Eficiencia (%)</label>
                                    <input type="number" min="10" max="100" step="any" id="offgrid-eficiencia" class="sq-input sq-input-compact" value="85" oninput="recalcularCargasOffgrid()">
                                </div>
                                <div>
                                    <label class="sq-label text-[11px]">Margen inversor (%)</label>
                                    <input type="number" min="0" max="100" step="any" id="offgrid-margen" class="sq-input sq-input-compact" value="25" oninput="recalcularCargasOffgrid()">
                                </div>
                            </div>
                            <div id="offgrid-resumen" class="mt-4"></div>
                        </div>
                    </div>

                    <!-- 2.4 Suministro y Tarifa (adaptado según tipo de sistema) -->
                    <div class="grid grid-cols-1 md:grid-cols-3 gap-x-5 gap-y-4 pt-2 border-t border-outline-variant/20">
                        <div class="md:col-span-3 sq-fieldset-title">3. Suministro, tarifa y radiación</div>
                        <div class="cli-red-field">
                            <label class="sq-label">Operador de Red</label>
                            <input type="text" name="operador_red" class="sq-input" value="${c.operador_red}">
                        </div>
                        <div class="cli-red-field">
                            <label class="sq-label">Tipo de Tarifa</label>
                            <select name="tipo_tarifa" class="sq-input">
                                <option value="Residencial" ${c.tipo_tarifa==='Residencial'?'selected':''}>Residencial</option>
                                <option value="Comercial" ${c.tipo_tarifa==='Comercial'?'selected':''}>Comercial</option>
                                <option value="Industrial" ${c.tipo_tarifa==='Industrial'?'selected':''}>Industrial</option>
                            </select>
                        </div>
                        <div class="cli-red-field">
                            <label class="sq-label">Costo Actual $/kWh *</label>
                            <input type="number" min="0" step="any" name="costo_kwh" class="sq-input" required value="${c.costo_kwh}">
                        </div>
                        <div>
                            <label class="sq-label">Cargas Especiales (kWh/día)</label>
                            <input type="number" step="any" name="cargas_especiales_kwh_dia" class="sq-input" value="${c.cargas_especiales_kwh_dia}" placeholder="Ej. Carro eléctrico 15 kWh/día">
                        </div>
                        <div class="md:col-span-2">
                            <label class="sq-label">Horas Sol Pico (HSP)</label>
                            <input type="number" step="any" min="0" max="24" id="inp-hsp" name="hsp" class="sq-input" value="${c.hsp}">
                            <p id="hsp-status" class="text-xs text-on-surface-variant mt-1.5">Se calcula automáticamente al seleccionar el municipio y puedes ajustarla manualmente.</p>
                        </div>
                    </div>
                </div>

                <!-- Footer dinámico según paso -->
                <div class="sq-modal-footer flex-wrap gap-2">
                    <div class="flex items-center gap-2">
                        <button type="button" id="cli-btn-prev" onclick="goToClienteStep(1)" class="sq-btn sq-btn-ghost hidden">
                            <span class="material-symbols-outlined text-[18px]">arrow_back</span> Volver a Datos
                        </button>
                        <button type="button" class="sq-btn sq-btn-ghost" onclick="cerrarClienteModal()">Cancelar</button>
                    </div>
                    <div class="flex items-center gap-2 ml-auto">
                        <button type="button" id="cli-btn-next" onclick="goToClienteStep(2)" class="sq-btn sq-btn-secondary">
                            Siguiente: Perfil Energético <span class="material-symbols-outlined text-[18px]">arrow_forward</span>
                        </button>
                        ${id ? `
                        <button type="button" id="cli-btn-dim" onclick="cerrarClienteModal(true)" class="sq-btn sq-btn-secondary hidden">
                            <span class="material-symbols-outlined text-[18px]">calculate</span> Ir al dimensionamiento
                        </button>` : ''}
                        <button type="submit" class="sq-btn sq-btn-primary">Guardar Cliente</button>
                    </div>
                </div>
            </form>
        </div>
    `;
    openModal(modalHtml, '4xl');
    clienteModalId = id;
    clienteFormSucio = false;
    const form = document.getElementById('cliente-form');
    form.addEventListener('input', () => { clienteFormSucio = true; });
    form.addEventListener('change', () => { clienteFormSucio = true; });
    beforeModalClose = asegurarClienteGuardadoAntesDeCerrar;

    goToClienteStep(1);
    selectTipoSistema(currentTipoSistema, { silent: true });
    selectFuentePerfil(currentFuentePerfil, { silent: true });
    toggleHistorial(true);
    renderClientArchivos();
    initSelectoresUbicacion(c);
    renderCargasOffgrid(c.cargas_offgrid_json);
    if (id) initPerfilEnergeticoUpload(id);
    else actualizarAvisoPromedio();
}

function goToClienteStep(step) {
    currentClienteStep = step === 2 ? 2 : 1;
    const step1 = document.getElementById('cli-step-1');
    const step2 = document.getElementById('cli-step-2');
    const btn1 = document.getElementById('cli-step-btn-1');
    const btn2 = document.getElementById('cli-step-btn-2');
    const prevBtn = document.getElementById('cli-btn-prev');
    const nextBtn = document.getElementById('cli-btn-next');
    const dimBtn = document.getElementById('cli-btn-dim');

    if (step1) step1.classList.toggle('hidden', currentClienteStep !== 1);
    if (step2) step2.classList.toggle('hidden', currentClienteStep !== 2);

    if (btn1 && btn2) {
        if (currentClienteStep === 1) {
            btn1.className = 'flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-label-bold transition-all bg-primary text-on-primary shadow-sm';
            btn2.className = 'flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-label-bold transition-all text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high';
        } else {
            btn2.className = 'flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-label-bold transition-all bg-primary text-on-primary shadow-sm';
            btn1.className = 'flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-label-bold transition-all text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high';
        }
    }

    if (prevBtn) prevBtn.classList.toggle('hidden', currentClienteStep === 1);
    if (nextBtn) nextBtn.classList.toggle('hidden', currentClienteStep === 2);
    if (dimBtn) dimBtn.classList.toggle('hidden', currentClienteStep === 1);
}

function selectTipoSistema(tipo, { silent = false } = {}) {
    currentTipoSistema = tipo || 'on_grid';
    document.querySelectorAll('.cli-tipo-card').forEach(btn => {
        const active = btn.dataset.tipo === currentTipoSistema;
        btn.classList.toggle('border-primary', active);
        btn.classList.toggle('bg-primary/10', active);
        btn.classList.toggle('shadow-sm', active);
        btn.classList.toggle('border-outline-variant/25', !active);
        btn.classList.toggle('bg-surface-container-low', !active);
    });

    // En Off-Grid no se requieren los campos de operador de red ni tarifa
    const isOffGrid = currentTipoSistema === 'off_grid';
    document.querySelectorAll('.cli-red-field').forEach(el => {
        el.classList.toggle('hidden', isOffGrid);
    });
    const costoInp = document.querySelector('[name="costo_kwh"]');
    if (costoInp) {
        if (isOffGrid) {
            costoInp.removeAttribute('required');
        } else {
            costoInp.setAttribute('required', 'required');
        }
    }

    if (!silent) {
        clienteFormSucio = true;
        if (isOffGrid && currentFuentePerfil !== 'cargas' && currentFuentePerfil !== 'manual') {
            selectFuentePerfil('cargas', { silent: true });
        }
    }
}

function selectFuentePerfil(fuente, { silent = false } = {}) {
    currentFuentePerfil = fuente || 'manual';
    document.querySelectorAll('.cli-fuente-card').forEach(btn => {
        const active = btn.dataset.fuente === currentFuentePerfil;
        btn.classList.toggle('border-primary', active);
        btn.classList.toggle('bg-primary/10', active);
        btn.classList.toggle('shadow-sm', active);
        btn.classList.toggle('border-outline-variant/25', !active);
        btn.classList.toggle('bg-surface-container-low', !active);
    });

    const pRecibo = document.getElementById('fuente-panel-recibo');
    const pAnalizador = document.getElementById('fuente-panel-analizador');
    const pManual = document.getElementById('fuente-panel-manual');
    const pCargas = document.getElementById('fuente-panel-cargas');
    const pSummary = document.getElementById('perfil-energetico-summary');

    if (pRecibo) pRecibo.classList.toggle('hidden', currentFuentePerfil !== 'recibo');
    if (pAnalizador) pAnalizador.classList.toggle('hidden', currentFuentePerfil !== 'analizador');
    if (pCargas) pCargas.classList.toggle('hidden', currentFuentePerfil !== 'cargas');
    // Mostrar resumen gráfico en recibo y analizador
    if (pSummary) pSummary.classList.toggle('hidden', currentFuentePerfil !== 'recibo' && currentFuentePerfil !== 'analizador');
    // Mostrar el bloque de consumo promedio / historial en 'manual', 'recibo' y 'analizador' (para ver/ajustar el resultado), pero ocultarlo en 'cargas'
    if (pManual) pManual.classList.toggle('hidden', currentFuentePerfil === 'cargas');

    if (!silent) clienteFormSucio = true;
}



async function uploadClientFiles(input) {
    if (!input.files || input.files.length === 0) return;
    let subidos = 0;
    let fallidos = 0;

    for (const file of input.files) {
        const fd = new FormData();
        fd.append('file', file);
        try {
            const res = await fetch('/api/clientes/upload', { method: 'POST', body: fd });
            if (!res.ok) {
                const detalle = await res.json().catch(() => ({}));
                throw new Error(detalle.detail || `el servidor respondió ${res.status}`);
            }
            currentArchivos.push(await res.json());
            subidos++;
        } catch (e) {
            fallidos++;
            console.error(`No se pudo subir ${file.name}:`, e);
            showToast(`No se pudo subir ${file.name}: ${e.message}`, 'error');
        }
    }
    input.value = '';
    renderClientArchivos();
    if (subidos > 0) {
        clienteFormSucio = true;
        // Si el cliente ya existe, el listado se registra en la base de datos en
        // este momento: antes el archivo quedaba huérfano si el modal se cerraba
        // sin pulsar "Guardar Cliente".
        await persistirArchivosCliente();
    }
    if (fallidos === 0 && subidos > 0) {
        showToast(clienteModalId ? 'Archivo guardado en el cliente' : 'Archivo cargado; pulsa "Guardar Cliente" para asociarlo', 'success');
    }
}

// Escribe el listado de adjuntos en el cliente sin tocar el resto de los datos.
async function persistirArchivosCliente() {
    if (!clienteModalId) return false;
    try {
        await API.put(`/clientes/${clienteModalId}/archivos`, { archivos_json: currentArchivos });
        return true;
    } catch (error) {
        console.error('El archivo se subió pero no se pudo asociar al cliente:', error);
        showToast(`El archivo se subió pero no se pudo asociar al cliente: ${error.message}`, 'error');
        return false;
    }
}

function removeClientFile(idx) {
    currentArchivos.splice(idx, 1);
    renderClientArchivos();
    clienteFormSucio = true;
    persistirArchivosCliente();
}

function renderClientArchivos() {
    const list = document.getElementById('cli-archivos-list');
    if (!list) return;
    
    if (currentArchivos.length === 0) {
        list.innerHTML = '<p class="text-sm text-on-surface-variant text-center py-2">No hay archivos adjuntos.</p>';
        return;
    }

    list.innerHTML = currentArchivos.map((a, i) => {
        const isPdf = a.name.toLowerCase().endsWith('.pdf');
        const isImg = a.name.toLowerCase().match(/\.(jpg|jpeg|png|gif|webp)$/);
        let icon = 'insert_drive_file';
        if (isPdf) icon = 'picture_as_pdf';
        if (isImg) icon = 'image';

        return `
        <div class="flex items-center justify-between bg-surface-container-high p-3 rounded-lg border border-outline-variant/50">
            <div class="flex items-center gap-3 overflow-hidden">
                <span class="material-symbols-outlined text-primary">${icon}</span>
                <a href="${a.url}" target="_blank" class="text-sm text-on-surface hover:text-primary hover:underline truncate">${a.name}</a>
            </div>
            <button type="button" class="p-1 text-on-surface-variant hover:text-error rounded-md hover:bg-surface-container-highest transition-colors" onclick="removeClientFile(${i})">
                <span class="material-symbols-outlined text-lg">close</span>
            </button>
        </div>
        `;
    }).join('');
}

function toggleHistorial(forceShow = false) {
    const grid = document.getElementById('historial-grid');
    if (forceShow || grid.classList.contains('hidden')) {
        grid.classList.remove('hidden');
    } else {
        grid.classList.add('hidden');
    }
    actualizarAvisoPromedio();
}

// Compara el promedio declarado con el promedio de los meses escritos. Un valor
// sacado del recibo por error (la lectura del contador, por ejemplo) solía
// quedar muy por encima de los meses reales sin que el usuario lo notara.
function actualizarAvisoPromedio() {
    const aviso = document.getElementById('historial-aviso');
    const campoConsumo = document.getElementById('inp-consumo');
    if (!aviso || !campoConsumo) return;
    const valores = [...document.querySelectorAll('.h-historial')]
        .map(campo => parseFloat(campo.value))
        .filter(valor => Number.isFinite(valor) && valor > 0);
    const formatear = (n) => n.toLocaleString('es-CO', { maximumFractionDigits: 1 });
    if (valores.length < 2) {
        aviso.classList.remove('text-error');
        aviso.textContent = valores.length === 1 ? 'Añade al menos dos meses para comparar el promedio.' : '';
        return;
    }
    const promedio = Math.round(valores.reduce((a, b) => a + b, 0) / valores.length * 10) / 10;
    const declarado = parseFloat(campoConsumo.value);
    if (!Number.isFinite(declarado) || Math.abs(promedio - declarado) / promedio > 0.15) {
        aviso.classList.add('text-error');
        aviso.innerHTML = `El promedio de los ${valores.length} meses es <b>${formatear(promedio)} kWh</b>, pero arriba dice ${formatear(declarado || 0)} kWh. Pulsa «Calcular Promedio» para usar el de los meses.`;
    } else {
        aviso.classList.remove('text-error');
        aviso.textContent = `Promedio de ${valores.length} meses: ${formatear(promedio)} kWh.`;
    }
}

function calcularPromedio() {
    const inputs = document.querySelectorAll('.h-historial');
    let sum = 0, count = 0;
    inputs.forEach(inp => {
        const val = parseFloat(inp.value);
        if (!isNaN(val)) { sum += val; count++; }
    });
    if (count > 0) {
        document.getElementById('inp-consumo').value = (sum / count).toFixed(1);
        actualizarAvisoPromedio();
        showToast('Promedio calculado', 'success');
    }
}

async function saveCliente(e, id) {
    e.preventDefault();
    // Un campo inválido dentro de un paso oculto no puede mostrar el aviso del
    // navegador: se cambia al paso correspondiente y se enfoca.
    const form = document.getElementById('cliente-form');
    if (form && !form.checkValidity()) {
        const malo = [...form.elements].find(el => el.willValidate && !el.checkValidity());
        if (malo) {
            const paso = malo.closest('[id^="cli-step-"]');
            if (paso && paso.classList.contains('hidden')) {
                goToClienteStep(Number(paso.id.replace('cli-step-', '')) || 1);
            }
            malo.focus();
            malo.reportValidity();
            return;
        }
    }
    try {
        const targetId = await guardarCliente(id);
        if (typeof stateCotizador !== 'undefined' && stateCotizador.clienteSelected && stateCotizador.clienteSelected.id === targetId) {
            selectCliente(targetId);
        }
        closeModal();
        fetchClientes();
    } catch (error) {
        showToast(error.message, 'error');
    }
}

// Reúne el contenido del formulario (datos, historial mensual y adjuntos).
function recolectarDatosCliente() {
    const form = document.getElementById('cliente-form');
    const fd = new FormData(form);
    const data = Object.fromEntries(fd.entries());
    // Los <input type="file"> también viajan en el FormData y no son datos del
    // cliente; se descartan para no mandar objetos vacíos al servidor.
    ['cli-archivos-input', 'recibo-energetico-input', 'perfil-energetico-input'].forEach(k => delete data[k]);
    data.ciudad = data.municipio || data.ciudad || '';

    ['consumo_mensual_kwh', 'costo_kwh', 'hsp', 'cargas_especiales_kwh_dia'].forEach(k => {
        data[k] = parseFloat(data[k]) || 0;
    });

    const historial = [];
    document.querySelectorAll('.h-historial').forEach(inp => {
        const val = parseFloat(inp.value);
        if (!isNaN(val)) historial.push(val);
    });
    data.historial_consumo = historial;
    data.archivos_json = currentArchivos;
    // La lista off-grid se lee del DOM porque sus filas se agregan y eliminan
    // dinámicamente y no participan del FormData.
    const offgridBase = typeof leerCargasOffgrid === 'function' ? leerCargasOffgrid() : { activo: false, equipos: [], parametros: {} };
    data.cargas_offgrid_json = {
        ...offgridBase,
        tipo_sistema: currentTipoSistema,
        fuente_perfil: currentFuentePerfil
    };
    return data;
}

// Persiste el cliente. Devuelve el id (el nuevo si acababa de crearse).
async function guardarCliente(id, { aviso = true } = {}) {
    const data = recolectarDatosCliente();
    let res;
    if (id) {
        await API.put(`/clientes/${id}`, data);
        if (aviso) showToast('Cliente actualizado', 'success');
        res = { id };
    } else {
        res = await API.post('/clientes', data);
        if (aviso) showToast('Cliente creado', 'success');
        clienteModalId = res.id;
    }
    clienteFormSucio = false;
    return res ? res.id : null;
}

// Guardián del modal: closeModal() lo llama antes de ocultarlo. Un clic fuera
// del formulario o el botón de continuar perdían la corrección del consumo y los
// archivos recién subidos; ahora eso se guarda primero y solo se descarta si el
// usuario lo confirma.
async function asegurarClienteGuardadoAntesDeCerrar() {
    if (!clienteFormSucio) return true;
    const form = document.getElementById('cliente-form');
    if (!form || !form.checkValidity()) {
        return confirm('Tienes cambios sin guardar y hay campos obligatorios incompletos. ¿Salir sin guardar?');
    }
    try {
        await guardarCliente(clienteModalId, { aviso: false });
        showToast('Cambios guardados', 'success');
        fetchClientes();
        return true;
    } catch (error) {
        console.error('No se pudo guardar el cliente al cerrar:', error);
        return confirm(`No se pudieron guardar los cambios (${error.message}). ¿Salir sin guardar?`);
    }
}

// Cierra el modal guardando lo pendiente. `continuar` lanza el dimensionamiento
// con el cliente ya persistido.
async function cerrarClienteModal(continuar = false) {
    const id = clienteModalId;
    await closeModal();
    if (continuar && id) crearCotizacionDesdeCliente(id);
}

function eliminarCliente(id) {
    confirmAction('¿Estás seguro de eliminar este cliente? Esto no se puede deshacer.', async () => {
        try {
            await API.delete(`/clientes/${id}`);
            showToast('Cliente eliminado', 'success');
            fetchClientes();
        } catch (error) {
            showToast(error.message, 'error');
        }
    });
}

function crearCotizacionDesdeCliente(id) {
    // Save to App state and jump to cotizador
    App.selectedClienteId = id;
    navigateTo('cotizador');
}
