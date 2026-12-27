/**
 * SunQuote — Cotizador Module
 */

let stateCotizador = {
    step: 1,
    tipoPropuesta: 'solar',
    clientes: [],
    clienteSelected: null,
    baseConsumo: 'promedio',
    paneles: [],
    inversores: [],
    baterias: [],
    materiales: [],
    productos: [],
    servicios: [],
    dimensionamiento: null,
    financiero: null,
    items: [], // Desglose
    removedAutoItems: [],
    cronograma: [],
    config: { margen: 30, deduccion: 50, inflacion: 10, degradacion: 0.74, aom: 1.5, aom_inc: 5, auto: 100, exc: 0, incluir_ley1715: true }
};

let chartInstance = null;
let proyeccionCharts = {};

// Carga las listas de inventario del cotizador. El inventario es GLOBAL:
// todas las empresas comparten el mismo catálogo, sin segmentación.
async function cargarListasEquipos() {
    const [resPa, resIn, resBa, resMat, resSer, resProd] = await Promise.all([
        API.get('/equipos?categoria=panel&activo=1'),
        API.get('/equipos?categoria=inversor&activo=1'),
        API.get('/equipos?categoria=bateria&activo=1'),
        API.get('/equipos?categoria=estructura&activo=1'),
        API.get('/equipos?categoria=servicio&activo=1'),
        API.get('/equipos?categoria=producto&activo=1')
    ]);
    stateCotizador.paneles = resPa.data;
    stateCotizador.inversores = resIn.data;
    stateCotizador.baterias = resBa.data;
    stateCotizador.materiales = resMat.data;
    stateCotizador.servicios = resSer.data;
    stateCotizador.productos = resProd.data;
}

async function renderCotizador() {
    const content = document.getElementById('app-content');
    content.innerHTML = `
        <div class="flex flex-col w-full p-4 lg:p-10 gap-8 fade-in max-w-7xl mx-auto">
            <div class="flex flex-col gap-3">
                <span class="font-label-bold text-label-bold text-primary tracking-widest uppercase">Generador de Propuestas</span>
                <h1 class="font-display-lg text-display-lg text-on-surface">Dimensionamiento y Cotización</h1>
            </div>

            <!-- Stepper -->
            <div class="sq-stepper">
                <div class="sq-step active" id="step1-btn" onclick="goToStep(1)">
                    <div class="sq-step-number">1</div> Perfil
                </div>
                <div class="sq-step-line" id="line1"></div>

                <div class="sq-step" id="step2-btn" onclick="goToStep(2)">
                    <div class="sq-step-number">2</div> Técnico
                </div>
                <div class="sq-step-line" id="line2"></div>

                <div class="sq-step" id="step3-btn" onclick="goToStep(3)">
                    <div class="sq-step-number">3</div> Financiero
                </div>
                <div class="sq-step-line" id="line3"></div>

                <div class="sq-step" id="step4-btn" onclick="goToStep(4)">
                    <div class="sq-step-number">4</div> Resumen
                </div>
            </div>

            <!-- Steps Content -->
            <div id="step-container" class="sq-card p-0 overflow-hidden min-h-[500px]">
                <div class="p-16 flex justify-center"><div class="sq-spinner"></div></div>
            </div>
        </div>
    `;

    // Load initial data
    try {
        const needClientes = !stateCotizador.clientes || stateCotizador.clientes.length === 0 || App.editCotizacionData;
        const needEquipos = !stateCotizador.paneles || stateCotizador.paneles.length === 0 || !stateCotizador._equiposLoaded;

        const promises = [];
        promises.push(needClientes ? API.get('/clientes?limit=100') : Promise.resolve({ data: stateCotizador.clientes }));
        promises.push(API.get('/configuracion'));
        promises.push(needEquipos ? cargarListasEquipos() : Promise.resolve());

        const [resCl, resConf] = await Promise.all(promises);

        if (needClientes) stateCotizador.clientes = resCl.data || [];
        stateCotizador._equiposLoaded = true;

        // Apply config
        if (resConf.margen_comercial) stateCotizador.config.margen = parseFloat(resConf.margen_comercial.valor);
        if (resConf.deduccion_renta) stateCotizador.config.deduccion = parseFloat(resConf.deduccion_renta.valor);
        if (resConf.inflacion_tarifa) stateCotizador.config.inflacion = parseFloat(resConf.inflacion_tarifa.valor);
        if (resConf.degradacion_anual) stateCotizador.config.degradacion = parseFloat(resConf.degradacion_anual.valor);
        if (resConf.aom_incremento) stateCotizador.config.aom_inc = parseFloat(resConf.aom_incremento.valor);

        // Load existing proposal for editing
        if (App.editCotizacionData) {
            const ed = App.editCotizacionData;
            const editId = App.editCotizacionId;
            App.editCotizacionData = null;
            App.editCotizacionId = null;

            stateCotizador.clienteSelected = typeof ed.cliente_id === 'object' ? ed.cliente_id : resCl.data.find(c => c.id === ed.cliente_id);
            stateCotizador.step = 4;
            stateCotizador.dimensionamiento = {
                panel: ed.panel || stateCotizador.paneles.find(p => p.id === ed.panel_id),
                inversor_sugerido: ed.inversor || stateCotizador.inversores.find(i => i.id === ed.inversor_id),
                potencia_kwp: ed.potencia_kwp,
                num_paneles: ed.num_paneles,
                produccion_diaria_kwh: ed.produccion_diaria_kwh,
                produccion_mensual_kwh: ed.produccion_mensual_kwh,
                area_requerida_m2: ed.area_requerida_m2,
                peso_total_kg: ed.peso_total_kg,
                cobertura_pct: ed.produccion_mensual_kwh && ed.cliente_consumo ? Math.round(ed.produccion_mensual_kwh / ed.cliente_consumo * 100) : 0,
                eficiencia_usada: 0.82,
                consumo_mensual_kwh: ed.cliente_consumo || 0,
                consumo_diario_kwh: 0,
                hsp: ed.cliente_hsp || 4.2
            };
            const rawItems = ed.items_json;
            if (Array.isArray(rawItems)) {
                stateCotizador.items = rawItems;
            } else if (rawItems && typeof rawItems === 'object') {
                stateCotizador.tipoPropuesta = rawItems.tipo_propuesta || 'solar';
                stateCotizador.items = rawItems.items || [];
                if (rawItems.incluir_ley1715 !== undefined) {
                    stateCotizador.config.incluir_ley1715 = rawItems.incluir_ley1715;
                }
            } else {
                stateCotizador.items = [];
            }
            stateCotizador.cronograma = Array.isArray(ed.cronograma_json) ? ed.cronograma_json : [];
            stateCotizador.financiero = {
                subtotal: ed.subtotal,
                margen: ed.margen_comercial_pct,
                total_inversion: ed.total_inversion,
                escenario_1: {
                    titulo: 'Sin Incentivos',
                    ahorro_mensual: ed.ahorro_mensual,
                    ahorro_anual: ed.ahorro_anual,
                    roi_meses: ed.roi_sin_incentivos_meses,
                    roi_anos: Math.round(ed.roi_sin_incentivos_meses / 12 * 10) / 10
                },
                escenario_2: {
                    titulo: 'Con Incentivos Ley 1715',
                    deduccion_renta: ed.total_inversion * (ed.deduccion_renta_pct / 100),
                    beneficio_fiscal: ed.total_inversion * (ed.deduccion_renta_pct / 100) * 0.33,
                    inversion_neta: ed.total_inversion - (ed.total_inversion * (ed.deduccion_renta_pct / 100) * 0.33),
                    ahorro_mensual: ed.ahorro_mensual,
                    ahorro_anual: ed.ahorro_anual,
                    roi_meses: ed.roi_con_incentivos_meses,
                    roi_anos: Math.round(ed.roi_con_incentivos_meses / 12 * 10) / 10
                },
                proyeccion: Array.isArray(ed.proyeccion_25_json) ? ed.proyeccion_25_json : [],
                resumen_25_anos: {
                    inversion_inicial: ed.total_inversion,
                    ahorro_neto_25: 0,
                    roi_total_pct: 0
                }
            };
            // Mark as editing
            App.editingCotizacionId = editId;
            // Al clonar una propuesta para el mismo cliente (hoy con ventiladores y
            // mañana con aires) el consecutivo nuevo no vuelve a aparecer en pantalla,
            // así que guardamos código y título para poder mostrarlos en el aviso.
            App.editingCotizacionInfo = { codigo: ed.codigo || '', titulo: ed.titulo || '' };
        }

        // Auto-select if arriving from Clients
        if (App.selectedClienteId) {
            const c = stateCotizador.clientes.find(x => x.id === App.selectedClienteId);
            if (c) {
                stateCotizador.clienteSelected = c;
                stateCotizador.step = 2;
                App.selectedClienteId = null; // consume it
            }
        }

        renderStep();
    } catch (error) {
        document.getElementById('step-container').innerHTML = `<div class="p-8 text-error text-center">Error inicializando cotizador: ${error.message}</div>`;
    }
}

function goToStep(s) {
    if (s > stateCotizador.step) {
        // Validation before moving forward
        if (s === 2 && !stateCotizador.clienteSelected) return showToast('Seleccione un cliente primero', 'error');
        if (s === 3 && !stateCotizador.dimensionamiento) return showToast('Complete el dimensionamiento', 'error');
        if (s === 4 && !stateCotizador.financiero) return showToast('Complete el análisis financiero', 'error');
    }
    stateCotizador.step = s;
    renderStep();
}

function renderStep() {
    // Update Stepper UI
    for(let i=1; i<=4; i++) {
        const btn = document.getElementById(`step${i}-btn`);
        if (btn) {
            btn.classList.remove('active', 'completed');
            if (i < stateCotizador.step) btn.classList.add('completed');
            if (i === stateCotizador.step) btn.classList.add('active');
        }
        const line = document.getElementById(`line${i}`);
        if (line) {
            line.classList.remove('active');
            if (i < stateCotizador.step) line.classList.add('active');
        }
    }

    const container = document.getElementById('step-container');
    container.innerHTML = '';

    if (stateCotizador.step === 1) renderStep1(container);
    else if (stateCotizador.step === 2) renderStep2(container);
    else if (stateCotizador.step === 3) renderStep3(container);
    else if (stateCotizador.step === 4) renderStep4(container);

    pintarAvisoEdicionPropuesta(container);
}

function pintarAvisoEdicionPropuesta(container) {
    const info = App.editingCotizacionInfo;
    if (!App.editingCotizacionId || !info) return;

    const aviso = document.createElement('div');
    aviso.className = 'mb-6 flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3';

    const icono = document.createElement('span');
    icono.className = 'material-symbols-outlined text-primary shrink-0';
    icono.textContent = 'edit_note';

    const texto = document.createElement('div');
    texto.className = 'min-w-0 flex-1';

    const lineaCodigo = document.createElement('p');
    lineaCodigo.className = 'text-sm font-bold text-primary';
    lineaCodigo.textContent = `Editando la propuesta ${info.codigo || 'guardada'}`;

    const lineaTitulo = document.createElement('p');
    lineaTitulo.className = 'text-xs text-on-surface-variant truncate';
    lineaTitulo.textContent = info.titulo || 'Sin título';

    texto.append(lineaCodigo, lineaTitulo);

    const salir = document.createElement('button');
    salir.type = 'button';
    salir.className = 'text-xs font-bold text-primary underline shrink-0';
    salir.textContent = 'Salir sin guardar';
    salir.onclick = () => {
        App.editingCotizacionId = null;
        App.editingCotizacionInfo = null;
        navigateTo('propuestas');
    };

    aviso.append(icono, texto, salir);
    container.prepend(aviso);
}

// ══════════════ STEP 1: PERFIL ══════════════
function renderStep1(container) {
    const opts = stateCotizador.clientes.map(c => `<option value="${c.id}" ${stateCotizador.clienteSelected?.id===c.id?'selected':''}>${c.nombre} (${c.ciudad})</option>`).join('');

    let profileHtml = '';
    if (stateCotizador.clienteSelected) {
        const c = stateCotizador.clienteSelected;
        profileHtml = `
            <div class="mt-8 bg-surface-container-high p-6 rounded-xl fade-in grid grid-cols-2 md:grid-cols-4 gap-6">
                <div>
                    <div class="text-[10px] text-on-surface-variant uppercase">Tarifa</div>
                    <div class="font-label-bold text-on-surface">${c.tipo_tarifa}</div>
                </div>
                <div>
                    <div class="text-[10px] text-on-surface-variant uppercase">Consumo Mes</div>
                    <div class="font-label-bold text-primary text-lg">${formatNumber(c.consumo_mensual_kwh)} kWh</div>
                </div>
                <div>
                    <div class="text-[10px] text-on-surface-variant uppercase">Valor Energía</div>
                    <div class="font-label-bold text-primary text-lg">${formatCurrency(c.costo_kwh)}</div>
                </div>
                <div>
                    <div class="text-[10px] text-on-surface-variant uppercase">Horas Sol (HSP)</div>
                    <div class="font-label-bold text-on-surface">${c.hsp}</div>
                </div>
            </div>
            <div class="mt-8 flex justify-end">
                <button onclick="goToStep(2)" class="sq-btn sq-btn-primary">${stateCotizador.tipoPropuesta === 'suministro' ? 'Continuar a Productos y Servicios' : 'Continuar al Diseño Técnico'} <span class="material-symbols-outlined">arrow_forward</span></button>
            </div>
        `;
    }

    container.innerHTML = `
        <div class="p-8 fade-in">
            <h2 class="font-headline-md mb-6">Selección de Cliente</h2>
            <div class="mb-6">
                <label class="sq-label">Tipo de propuesta</label>
                <select id="tipo-propuesta" class="sq-input" onchange="cambiarTipoPropuesta(this.value)">
                    <option value="solar" ${stateCotizador.tipoPropuesta === 'solar' ? 'selected' : ''}>Planta solar fotovoltaica</option>
                    <option value="suministro" ${stateCotizador.tipoPropuesta === 'suministro' ? 'selected' : ''}>Suministro de productos y servicios</option>
                </select>
                <p class="text-xs text-on-surface-variant mt-2">Cotiza lámparas solares, postes, pedestales, instalación, mantenimiento y otros ítems del inventario.</p>
            </div>
            <div class="flex flex-col md:flex-col md:flex-row gap-4 items-end">
                <div class="flex-1 w-full">
                    <label class="sq-label">Seleccionar Cliente Existente</label>
                    <select id="select-cliente" class="sq-input" onchange="selectCliente(this.value)">
                        <option value="">-- Seleccione --</option>
                        ${opts}
                    </select>
                </div>
                <div class="pb-2 text-on-surface-variant">o</div>
                <button onclick="navigateTo('clientes')" class="sq-btn sq-btn-secondary w-full md:w-auto h-[42px]">Nuevo Cliente</button>
            </div>
            ${profileHtml}
        </div>
    `;
}

function cambiarTipoPropuesta(tipo) {
    stateCotizador.tipoPropuesta = tipo === 'suministro' ? 'suministro' : 'solar';
    stateCotizador.dimensionamiento = null;
    stateCotizador.financiero = null;
    stateCotizador.items = [];
    stateCotizador.removedAutoItems = [];
    if (stateCotizador.tipoPropuesta === 'suministro' && stateCotizador.clienteSelected) {
        stateCotizador.dimensionamiento = { potencia_kwp: 0, num_paneles: 0, produccion_diaria_kwh: 0, produccion_mensual_kwh: 0, area_requerida_m2: 0, peso_total_kg: 0, hsp: 0, consumo_mensual_kwh: 0, consumo_diario_kwh: 0, cobertura_pct: 0 };
    }
    renderStep();
}

async function selectCliente(id) {
    if (!id) {
        stateCotizador.clienteSelected = null;
        renderStep();
        return;
    }
    try {
        const cliente = await API.get(`/clientes/${id}`);
        stateCotizador.clienteSelected = cliente;
        stateCotizador.dimensionamiento = null;
        stateCotizador.items = [];
        stateCotizador.removedAutoItems = [];
        if (stateCotizador.tipoPropuesta === 'suministro') {
            stateCotizador.dimensionamiento = { potencia_kwp: 0, num_paneles: 0, produccion_diaria_kwh: 0, produccion_mensual_kwh: 0, area_requerida_m2: 0, peso_total_kg: 0, hsp: 0, consumo_mensual_kwh: 0, consumo_diario_kwh: 0, cobertura_pct: 0 };
        }
        renderStep();
    } catch (e) {
        showToast('Error al cargar datos del cliente', 'error');
    }
}

// ══════════════ STEP 2: TÉCNICO ══════════════
async function renderStep2(container) {
    if (stateCotizador.tipoPropuesta === 'suministro') {
        renderStep2Suministro(container);
        return;
    }
    // Si no hay dimensionamiento previo, haz uno por defecto con el primer panel
    if (!stateCotizador.dimensionamiento && stateCotizador.paneles.length > 0) {
        await executeDimensionamiento(stateCotizador.paneles[0].id);
    }

    const c = stateCotizador.clienteSelected;
    const d = stateCotizador.dimensionamiento;

    if (!d) {
        container.innerHTML = `<div class="p-8 text-center text-on-surface-variant">No hay paneles disponibles en el inventario para dimensionar.</div>`;
        return;
    }

    const optsPanel = stateCotizador.paneles.map(p => `<option value="${p.id}" ${d.panel.id==p.id?'selected':''}>${p.marca} ${p.potencia_wp}Wp</option>`).join('');

    // Check if suggested inverter is in the list, otherwise add it as option
    let invOptions = '';
    stateCotizador.inversores.forEach(i => {
        const sel = (d.inversor_sugerido && d.inversor_sugerido.id == i.id) ? 'selected' : '';
        invOptions += `<option value="${i.id}" ${sel}>${i.marca} ${i.potencia_kw}kW - ${i.tipo}</option>`;
    });

    let h = c ? (c.historial_consumo || c.cliente_historial) : [];
    while (typeof h === 'string') {
        try {
            const p = JSON.parse(h);
            if (p === h) break;
            h = p;
        } catch {
            if (typeof h === 'string' && h.includes(',')) {
                h = h.split(',').map(v => v.trim());
            } else { break; }
        }
    }
    const validHist = (Array.isArray(h) ? h : []).map(v => Number(v)).filter(v => !isNaN(v) && v > 0);
    const baseCons = d.consumo_mensual_kwh || (c ? c.consumo_mensual_kwh : 0) || 0;

    const ultConsumo = validHist.length > 0 ? validHist[validHist.length - 1] : baseCons;
    const maxConsumo = validHist.length > 0 ? Math.max(...validHist) : baseCons;
    const minConsumo = validHist.length > 0 ? Math.min(...validHist) : baseCons;

    container.innerHTML = `
        <div class="p-8 lg:p-10 fade-in flex flex-col gap-10">

            <!-- Encabezado del Paso 2 con botón de acción destacado -->
            <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-outline-variant/30">
                <div>
                    <h2 class="font-headline-md text-headline-md text-on-surface">Diseño Técnico y Selección de Equipos</h2>
                    <p class="text-sm text-on-surface-variant mt-1">Configura el dimensionamiento o añade nuevos equipos al catálogo sin salir del cotizador.</p>
                </div>
                <button type="button" onclick="openCrearProductoCotizador()" class="sq-btn sq-btn-primary flex items-center gap-2 shadow-lg" style="background:#ffc800; color:#3e2e00; font-weight:700;">
                    <span class="material-symbols-outlined text-[20px]">add_circle</span>
                    <span>+ AGREGAR AL INVENTARIO</span>
                </button>
            </div>

            <!-- Fila de Controles -->
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <div>
                    <label class="sq-label">Base de Consumo</label>
                    <select id="dim-base-consumo" class="sq-input" onchange="triggerDimensionamiento()">
                        <option value="promedio" ${stateCotizador.baseConsumo === 'promedio' ? 'selected' : ''}>Promedio Mensual</option>
                        <option value="ultimo" ${stateCotizador.baseConsumo === 'ultimo' ? 'selected' : ''}>Último Mes</option>
                        <option value="mayor" ${stateCotizador.baseConsumo === 'mayor' ? 'selected' : ''}>Mes de Mayor Consumo</option>
                    </select>
                </div>
                <div>
                    <div class="flex justify-between items-center mb-1">
                        <label class="sq-label !mb-0">Panel Solar</label>
                        <div class="flex items-center gap-2">
                            <button type="button" onclick="openEditarProductoDesdeCotizador(document.getElementById('dim-panel').value)" class="text-xs text-on-surface-variant hover:text-primary flex items-center gap-0.5" title="Editar panel seleccionado en el inventario">
                                <span class="material-symbols-outlined text-[14px]">edit</span> Editar
                            </button>
                            <button type="button" onclick="openCrearProductoCotizador('panel')" class="text-xs text-primary hover:underline flex items-center gap-0.5" title="Crear nuevo panel en inventario">
                                <span class="material-symbols-outlined text-[14px]">add</span> Nuevo
                            </button>
                        </div>
                    </div>
                    <select id="dim-panel" class="sq-input" onchange="if(this.value==='__nuevo_panel__'){openCrearProductoCotizador('panel');this.value='${d.panel.id}';}else{triggerDimensionamiento();}">
                        ${optsPanel}
                        <option value="__nuevo_panel__" style="color:#ffc800; font-weight:bold;">➕ Crear nuevo panel en inventario...</option>
                    </select>
                </div>
                <div>
                    <div class="flex justify-between items-center mb-1">
                        <label class="sq-label !mb-0">Inversor</label>
                        <div class="flex items-center gap-2">
                            <button type="button" onclick="openEditarProductoDesdeCotizador(document.getElementById('dim-inversor').value)" class="text-xs text-on-surface-variant hover:text-primary flex items-center gap-0.5" title="Editar inversor seleccionado en el inventario">
                                <span class="material-symbols-outlined text-[14px]">edit</span> Editar
                            </button>
                            <button type="button" onclick="openCrearProductoCotizador('inversor')" class="text-xs text-primary hover:underline flex items-center gap-0.5" title="Crear nuevo inversor en inventario">
                                <span class="material-symbols-outlined text-[14px]">add</span> Nuevo
                            </button>
                        </div>
                    </div>
                    <select id="dim-inversor" class="sq-input" onchange="if(this.value==='__nuevo_inversor__'){openCrearProductoCotizador('inversor');this.value='${d.inversor_sugerido ? d.inversor_sugerido.id : ''}';}else{triggerDimensionamiento();}">
                        ${invOptions}
                        <option value="__nuevo_inversor__" style="color:#ffc800; font-weight:bold;">➕ Crear nuevo inversor en inventario...</option>
                    </select>
                </div>
                <div>
                    <label class="sq-label">Eficiencia (%)</label>
                    <input type="number" id="dim-eficiencia" class="sq-input" value="${d.eficiencia_usada * 100}" onchange="triggerDimensionamiento()">
                </div>
                <div>
                    <label class="sq-label">Margen Comercial</label>
                    <div class="flex items-center gap-3">
                        <input type="range" id="dim-margen" class="flex-1 accent-primary" min="0" max="50" step="1" value="${stateCotizador.config.margen}" oninput="updateStep2Margen(this.value)">
                        <span id="dim-margen-val" class="font-label-bold text-primary text-lg min-w-[48px] text-right">${stateCotizador.config.margen}%</span>
                    </div>
                </div>
            </div>

            <!-- Datos de Consumo -->
            <div class="flex flex-wrap items-center gap-6 p-6 bg-surface-container-high rounded-xl">
                <div class="flex items-center gap-4">
                    <span class="material-symbols-outlined text-primary text-[28px]">bolt</span>
                    <div>
                        <div class="text-[10px] text-on-surface-variant uppercase tracking-wider">Consumo Promedio</div>
                        <div class="font-label-bold text-on-surface text-xl">${formatNumber(d.consumo_mensual_kwh)} kWh</div>
                    </div>
                </div>
                <div class="w-px h-10 bg-outline-variant/30 hidden sm:block"></div>
                <div class="flex items-center gap-4">
                    <span class="material-symbols-outlined text-primary text-[28px]">history</span>
                    <div>
                        <div class="text-[10px] text-on-surface-variant uppercase tracking-wider">Último Consumo</div>
                        <div class="font-label-bold text-on-surface text-xl">${formatNumber(ultConsumo)} kWh</div>
                    </div>
                </div>
                <div class="w-px h-10 bg-outline-variant/30 hidden sm:block"></div>
                <div class="flex items-center gap-4">
                    <span class="material-symbols-outlined text-primary text-[28px]">trending_up</span>
                    <div>
                        <div class="text-[10px] text-on-surface-variant uppercase tracking-wider">Consumo Más Alto</div>
                        <div class="font-label-bold text-on-surface text-xl">${formatNumber(maxConsumo)} kWh</div>
                    </div>
                </div>
                <div class="w-px h-10 bg-outline-variant/30 hidden sm:block"></div>
                <div class="flex items-center gap-4">
                    <span class="material-symbols-outlined text-primary text-[28px]">trending_down</span>
                    <div>
                        <div class="text-[10px] text-on-surface-variant uppercase tracking-wider">Consumo Menor</div>
                        <div class="font-label-bold text-on-surface text-xl">${formatNumber(minConsumo)} kWh</div>
                    </div>
                </div>
                <div class="w-px h-10 bg-outline-variant/30 hidden sm:block"></div>
                <div class="flex items-center gap-4">
                    <span class="material-symbols-outlined text-primary text-[28px]">wb_sunny</span>
                    <div>
                        <div class="text-[10px] text-on-surface-variant uppercase tracking-wider">Consumo Diario</div>
                        <div class="font-label-bold text-on-surface text-xl">${d.consumo_diario_kwh || 0} kWh/día</div>
                    </div>
                </div>
                <div class="w-px h-10 bg-outline-variant/30 hidden sm:block"></div>
                <div class="flex items-center gap-4">
                    <span class="material-symbols-outlined text-primary text-[28px]">hdr_strong</span>
                    <div>
                        <div class="text-[10px] text-on-surface-variant uppercase tracking-wider">HSP</div>
                        <div class="font-label-bold text-on-surface text-xl">${d.hsp || 0} h</div>
                    </div>
                </div>
            </div>

            <!-- Sistema Propuesto -->
            <div>
                <div class="flex justify-between items-center mb-6">
                    <h3 class="font-headline-md text-headline-md text-on-surface">Sistema Propuesto</h3>
                    <div class="text-right">
                        <div class="text-[10px] text-on-surface-variant uppercase tracking-wider mb-1">Cobertura</div>
                        <div id="card-cobertura-val" class="font-display-lg text-primary text-4xl">${d.cobertura_pct || 0}%</div>
                    </div>
                </div>

                <div class="grid grid-cols-2 lg:grid-cols-4 gap-6">
                    <div class="bg-surface-container-low border border-outline-variant/30 p-8 lg:p-10 rounded-xl text-center">
                        <span class="material-symbols-outlined text-primary text-[40px] mb-4">solar_power</span>
                        <div id="card-potencia-val" class="font-display-lg text-on-surface text-4xl mb-2">${d.potencia_kwp || 0} <span class="text-xl">kWp</span></div>
                        <div class="text-sm text-on-surface-variant uppercase tracking-wider font-medium">Potencia Instalada</div>
                    </div>

                    <div class="bg-surface-container-low border border-outline-variant/30 p-8 lg:p-10 rounded-xl text-center">
                        <span class="material-symbols-outlined text-primary text-[40px] mb-4">grid_view</span>
                        <div id="card-paneles-val" class="font-display-lg text-on-surface text-4xl mb-2">${d.num_paneles || 0} <span class="text-xl">Und</span></div>
                        <div class="text-sm text-on-surface-variant uppercase tracking-wider font-medium">Cantidad Paneles</div>
                    </div>

                    <div class="bg-surface-container-low border border-outline-variant/30 p-8 lg:p-10 rounded-xl text-center">
                        <span class="material-symbols-outlined text-on-surface-variant text-[40px] mb-4">electric_bolt</span>
                        <div id="card-produccion-val" class="font-display-lg text-on-surface text-3xl mb-2">${formatNumber(d.produccion_mensual_kwh)} <span class="text-lg">kWh</span></div>
                        <div class="text-sm text-on-surface-variant uppercase tracking-wider font-medium">Producción Mensual</div>
                    </div>

                    <div class="bg-surface-container-low border border-outline-variant/30 p-8 lg:p-10 rounded-xl text-center">
                        <span class="material-symbols-outlined text-on-surface-variant text-[40px] mb-4">architecture</span>
                        <div id="card-area-val" class="font-display-lg text-on-surface text-3xl mb-2">${d.area_requerida_m2 || 0} <span class="text-lg">m²</span></div>
                        <div id="card-peso-val" class="text-sm text-on-surface-variant uppercase tracking-wider font-medium">Área · ${d.peso_total_kg || 0} kg</div>
                    </div>
                </div>
            </div>

            <!-- Grilla de Ítems (BOM) -->
            <div class="bg-surface-container-high rounded-xl overflow-hidden border border-outline-variant/20">
                <div class="p-5 lg:p-6 border-b border-outline-variant/20 flex flex-wrap justify-between items-center gap-4 bg-surface-container-highest">
                    <div>
                        <h3 class="font-headline-md text-headline-md text-on-surface">Equipos, Materiales y Servicios</h3>
                        <p class="text-xs text-on-surface-variant mt-0.5">Componentes de la planta y materiales complementarios.</p>
                    </div>
                    <button type="button" onclick="openCrearProductoCotizador()" class="sq-btn sq-btn-primary sq-btn-sm flex items-center gap-1.5 shadow-md">
                        <span class="material-symbols-outlined text-[18px]">add_circle</span> Nuevo Producto al Inventario
                    </button>
                </div>
                <div class="p-5 lg:p-6 grid grid-cols-1 md:grid-cols-12 gap-4 items-end bg-surface-container-low border-b border-outline-variant/20">
                    <div class="md:col-span-6">
                        <div class="flex justify-between items-center mb-1">
                            <label class="sq-label !mb-0">Agregar Ítem Extra</label>
                            <div class="flex items-center gap-2">
                                <button type="button" id="btn-edit-extra-item" onclick="editarItemExtraSeleccionado('extra-item-id')" class="text-xs text-on-surface-variant hover:text-primary flex items-center gap-0.5 hidden" title="Editar este producto en inventario">
                                    <span class="material-symbols-outlined text-[14px]">edit</span> Editar producto
                                </button>
                                <button type="button" onclick="openCrearProductoCotizador()" class="text-xs text-primary hover:underline flex items-center gap-1">
                                    <span class="material-symbols-outlined text-[14px]">add</span> Crear en inventario
                                </button>
                            </div>
                        </div>
                        <select id="extra-item-id" class="sq-input" onchange="onChangeExtraItem(this.value, 'btn-edit-extra-item')">
                            <option value="">-- Seleccionar --</option>
                            <option value="__nuevo_item__" style="color:#ffc800; font-weight:bold;">➕ Crear nuevo producto / equipo en inventario...</option>
                            ${stateCotizador.paneles.length ? `<optgroup label="Paneles">
                                ${stateCotizador.paneles.map(p => `<option value="pan-${p.id}">${p.marca} ${p.modelo}</option>`).join('')}
                            </optgroup>` : ''}
                            ${stateCotizador.inversores.length ? `<optgroup label="Inversores">
                                ${stateCotizador.inversores.map(i => `<option value="inv-${i.id}">${i.marca} ${i.modelo}</option>`).join('')}
                            </optgroup>` : ''}
                            ${stateCotizador.baterias.length ? `<optgroup label="Baterías">
                                ${stateCotizador.baterias.map(b => `<option value="bat-${b.id}">${b.marca} ${b.modelo}</option>`).join('')}
                            </optgroup>` : ''}
                            ${stateCotizador.productos.length ? `<optgroup label="Productos">
                                ${stateCotizador.productos.map(p => `<option value="prod-${p.id}">${p.marca} ${p.modelo}</option>`).join('')}
                            </optgroup>` : ''}
                            ${stateCotizador.materiales.length ? `<optgroup label="Materiales">
                                ${stateCotizador.materiales.map(m => `<option value="mat-${m.id}">${m.modelo}</option>`).join('')}
                            </optgroup>` : ''}
                            ${stateCotizador.servicios.length ? `<optgroup label="Servicios">
                                ${stateCotizador.servicios.map(s => `<option value="ser-${s.id}">${s.modelo}</option>`).join('')}
                            </optgroup>` : ''}
                        </select>
                    </div>
                    <div class="md:col-span-3">
                        <label class="sq-label">Cantidad</label>
                        <input type="number" id="extra-item-qty" class="sq-input" value="1" min="0.1" step="any">
                    </div>
                    <div class="md:col-span-3">
                        <button onclick="addExtraItem()" class="sq-btn sq-btn-secondary w-full">Añadir</button>
                    </div>
                </div>
                <div class="overflow-x-auto" id="bom-table-wrapper">
                    ${getBOMTableHTML('solar')}
                </div>
            </div>

        </div>
        <div class="px-8 lg:px-10 pb-8 lg:pb-10 flex justify-between border-t border-outline-variant/30 pt-6 lg:pt-8">
            <button onclick="goToStep(1)" class="sq-btn sq-btn-ghost">Atrás</button>
            <button onclick="prepareAndGoToStep3()" class="sq-btn sq-btn-primary">Continuar al Financiero <span class="material-symbols-outlined">arrow_forward</span></button>
        </div>
    `;
}

function renderStep2Suministro(container) {
    const grupos = [
        ['Productos', 'prod', stateCotizador.productos],
        ['Materiales', 'mat', stateCotizador.materiales],
        ['Servicios', 'ser', stateCotizador.servicios],
        ['Paneles solares', 'pan', stateCotizador.paneles],
        ['Inversores', 'inv', stateCotizador.inversores],
        ['Baterías', 'bat', stateCotizador.baterias]
    ];
    const opciones = grupos.map(([label, prefijo, lista]) => lista.length ? `<optgroup label="${label}">${lista.map(e => `<option value="${prefijo}-${e.id}">${e.marca ? e.marca + ' ' : ''}${e.modelo}</option>`).join('')}</optgroup>` : '').join('');
    const margen = stateCotizador.config.margen || 0;
    const total = (stateCotizador.items || []).reduce((s, i) => s + pvItem(i) * (Number(i.cantidad) || 0), 0);
    container.innerHTML = `
        <div class="p-8 lg:p-10 fade-in flex flex-col gap-8">
            <div class="flex flex-wrap justify-between items-start gap-4">
                <div>
                    <h2 class="font-headline-md text-on-surface">Productos y servicios</h2>
                    <p class="text-on-surface-variant mt-2">Agrega los elementos que formarán parte de la propuesta y define sus cantidades.</p>
                    <label class="inline-flex items-center gap-2 cursor-pointer text-xs font-label-bold text-primary mt-2 bg-primary/10 hover:bg-primary/20 px-3 py-1.5 rounded-lg border border-primary/20 transition-colors">
                        <input type="checkbox" id="check-crono-suministro-step2" ${stateCotizador.cronograma && stateCotizador.cronograma.length > 0 ? 'checked' : ''} onchange="toggleCronogramaSuministro(this.checked)" class="w-4 h-4 accent-primary rounded cursor-pointer">
                        <span>Incluir cronograma de trabajo en la propuesta</span>
                    </label>
                </div>
                <button type="button" onclick="openCrearProductoCotizador()" class="sq-btn sq-btn-primary sq-btn-sm flex items-center gap-1.5 shadow-md">
                    <span class="material-symbols-outlined text-[18px]">add_circle</span> Nuevo Producto al Inventario
                </button>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-12 gap-4 items-end p-6 bg-surface-container-low rounded-xl border border-outline-variant/20">
                <div class="md:col-span-6">
                    <div class="flex justify-between items-center mb-1">
                        <label class="sq-label !mb-0">Producto o servicio</label>
                        <div class="flex items-center gap-2">
                            <button type="button" id="btn-edit-extra-item-sum" onclick="editarItemExtraSeleccionado('extra-item-id')" class="text-xs text-on-surface-variant hover:text-primary flex items-center gap-0.5 hidden" title="Editar este producto en inventario">
                                <span class="material-symbols-outlined text-[14px]">edit</span> Editar producto
                            </button>
                            <button type="button" onclick="openCrearProductoCotizador()" class="text-xs text-primary hover:underline flex items-center gap-1">
                                <span class="material-symbols-outlined text-[14px]">add</span> Crear en inventario
                            </button>
                        </div>
                    </div>
                    <select id="extra-item-id" class="sq-input" onchange="onChangeExtraItem(this.value, 'btn-edit-extra-item-sum')">
                        <option value="">-- Seleccionar --</option>
                        <option value="__nuevo_item__" style="color:#ffc800; font-weight:bold;">➕ Crear nuevo producto / equipo en inventario...</option>
                        ${opciones}
                    </select>
                </div>
                <div class="md:col-span-3"><label class="sq-label">Cantidad</label><input type="number" id="extra-item-qty" class="sq-input" value="1" min="0.1" step="any"></div>
                <div class="md:col-span-3"><button onclick="addExtraItem()" class="sq-btn sq-btn-secondary w-full">Añadir ítem</button></div>
            </div>
            <div class="bg-surface-container-high rounded-xl overflow-hidden border border-outline-variant/20">
                <div class="p-5 bg-surface-container-highest"><h3 class="font-headline-md text-on-surface">Detalle de la propuesta</h3></div>
                <div class="overflow-x-auto" id="bom-table-wrapper">
                    ${getBOMTableHTML('suministro')}
                </div>
            </div>
            <div class="flex justify-between"><button onclick="goToStep(1)" class="sq-btn sq-btn-ghost">Atrás</button><button onclick="prepareAndGoToStep3()" class="sq-btn sq-btn-primary">Continuar al Financiero <span class="material-symbols-outlined">arrow_forward</span></button></div>
        </div>`;
}

async function executeDimensionamiento(panel_id, inversor_id = null, eficiencia = null, baseConsumo = 'promedio') {
    const c = stateCotizador.clienteSelected;
    let consumo_usar = c.consumo_mensual_kwh;

    if (c.historial_consumo && c.historial_consumo.length > 0) {
        if (baseConsumo === 'ultimo') {
            consumo_usar = c.historial_consumo[c.historial_consumo.length - 1];
        } else if (baseConsumo === 'mayor') {
            consumo_usar = Math.max(...c.historial_consumo);
        }
    } else if (baseConsumo !== 'promedio') {
        showToast('No hay historial de consumo, usando promedio', 'info');
        stateCotizador.baseConsumo = 'promedio';
    }

    try {
        const payload = {
            consumo_mensual_kwh: parseFloat(consumo_usar) || 0,
            costo_kwh: parseFloat(c.costo_kwh) || 0,
            hsp: parseFloat(c.hsp) || 4.2,
            cargas_especiales_kwh_dia: parseFloat(c.cargas_especiales_kwh_dia) || 0,
            panel_id: parseInt(panel_id)
        };
        if (inversor_id) payload.inversor_id = parseInt(inversor_id);
        if (eficiencia) payload.eficiencia = parseFloat(eficiencia) / 100;

        const res = await API.post('/cotizaciones/dimensionar', payload);
        stateCotizador.dimensionamiento = res;

        rebuildBOM();
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function triggerDimensionamiento() {
    const pEl = document.getElementById('dim-panel');
    const iEl = document.getElementById('dim-inversor');
    const efEl = document.getElementById('dim-eficiencia');
    const bcEl = document.getElementById('dim-base-consumo');
    if (!pEl || !iEl || !efEl || !bcEl) return;

    const pId = pEl.value;
    const iId = iEl.value;
    const ef = efEl.value;
    const bC = bcEl.value;

    stateCotizador.baseConsumo = bC;

    // Indicador sutil sin tocar inputs (evita parpadeo/foco perdido)
    const container = document.getElementById('step-container');
    if (container) {
        container.style.opacity = '0.7';
        container.style.pointerEvents = 'none';
    }

    await executeDimensionamiento(pId, iId, ef, bC);

    if (container) {
        container.style.opacity = '';
        container.style.pointerEvents = '';
    }

    if (stateCotizador.step === 2) {
        renderBOMTable();
        actualizarPreciosTabla();
        actualizarCardsDimensionamiento();
    } else {
        renderStep();
    }
}

function rebuildBOM() {
    const d = stateCotizador.dimensionamiento;
    const conf = stateCotizador.config;
    let autoItems = [];

    const textoEquipo = (equipo) => `${equipo?.marca || ''} ${equipo?.modelo || ''}`.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const buscarEquipo = (lista, texto) => lista.find(e => textoEquipo(e).includes(texto)) || null;
    const equipoAutoActual = (id, lista) => {
        const item = (stateCotizador.items || []).find(i => i.id === id && i.isAuto);
        return item ? lista.find(e => e.id === item.equipo_id) || null : null;
    };
    const elegirEquipo = (id, lista, preferido, fallback) => equipoAutoActual(id, lista) || buscarEquipo(lista, preferido) || fallback;

    // Helper para añadir item auto
    const addAuto = (id, equipo, cant, catName, defaultNombre) => {
        if (!equipo && !defaultNombre) return;
        const eqId = equipo ? equipo.id : 0;
        const nombre = equipo ? `${equipo.marca ? equipo.marca + ' ' : ''}${equipo.modelo}`.trim() : defaultNombre;
        const costo = equipo ? equipo.costo : 0;
        const iva = equipo ? !!equipo.iva : true;
        autoItems.push({
            id,
            equipo_id: eqId,
            categoria: catName,
            nombre,
            cantidad: cant,
            precio_unitario: costo,
            iva,
            subtotal: cant * costo,
            isAuto: true
        });
    };

    // 1. INVERSOR — plantilla predeterminada para nuevas cotizaciones
    const inversor = elegirEquipo('auto-inversor', stateCotizador.inversores, 'sun2000-10ktl-m1', d.inversor_sugerido);
    if (inversor) {
        d.inversor_sugerido = inversor;
        addAuto('auto-inversor', inversor, 1, 'inversor');
    }

    // 2. PANEL SOLAR
    const panel = elegirEquipo('auto-panel', stateCotizador.paneles, 'cs7n-730tb-ag', d.panel);
    if (panel) {
        d.panel = panel;
        addAuto('auto-panel', panel, d.num_paneles, 'panel');
    }

    // 3. BATERÍA
    const bat = elegirEquipo('auto-bateria', stateCotizador.baterias, 'fla48230', stateCotizador.baterias[0]);
    if (bat) {
        addAuto('auto-bateria', bat, 1, 'bateria');
    }

    // 4. SERVICIO DE INSTALACIÓN
    const mo = elegirEquipo('auto-mo', stateCotizador.servicios, 'servicio de instalacion', null);
    if (mo) {
        addAuto('auto-mo', mo, 1, 'servicio');
    }

    // 5. ACCESORIOS DE INSTALACIÓN
    const acc = elegirEquipo('auto-acc', stateCotizador.materiales, 'accesorios de instalacion', null);
    if (acc) {
        addAuto('auto-acc', acc, 1, 'estructura');
    }

    // 6. CERTIFICACIÓN RETIE
    const retie = elegirEquipo('auto-retie', stateCotizador.servicios, 'certificacion retie', null);
    if (retie) {
        addAuto('auto-retie', retie, 1, 'servicio');
    }

    // 7. DISEÑO E INGENIERÍA
    const dis = elegirEquipo('auto-dis', stateCotizador.servicios, 'diseno e ingenieria', null);
    if (dis) {
        addAuto('auto-dis', dis, 1, 'servicio');
    }

    // 8. TRÁMITE INCENTIVOS UPME
    const inc = elegirEquipo('auto-inc', stateCotizador.servicios, 'tramite incentivos upme', null);
    if (inc) {
        addAuto('auto-inc', inc, 1, 'servicio');
    }

    // 9. TRÁMITE OPERADOR DE RED
    const opRed = elegirEquipo('auto-opred', stateCotizador.servicios, 'tramite operador de red', null);
    if (opRed) {
        addAuto('auto-opred', opRed, 1, 'servicio');
    }

    // 10. TRANSPORTE DE EQUIPOS Y PERSONAL
    const trans = elegirEquipo('auto-trans', stateCotizador.servicios, 'transporte de equipos y personal', null);
    if (trans) {
        addAuto('auto-trans', trans, 1, 'servicio');
    }

    if (!stateCotizador.items) stateCotizador.items = [];
    if (!stateCotizador.removedAutoItems) stateCotizador.removedAutoItems = [];

    let finalItems = [];
    for (let ai of autoItems) {
        if (!stateCotizador.removedAutoItems.includes(ai.id)) {
            finalItems.push(ai);
        }
    }

    for (let mi of stateCotizador.items) {
        if (!mi.isAuto) finalItems.push(mi);
    }

    stateCotizador.items = finalItems;
}

function addExtraItem() {
    const rawVal = document.getElementById('extra-item-id').value;
    const qty = parseFloat(document.getElementById('extra-item-qty').value) || 1;
    if (!rawVal) return;

    const [type, strId] = rawVal.split('-');
    const eqId = parseInt(strId);

    let eq = null;
    if (type === 'pan') eq = stateCotizador.paneles.find(e => e.id === eqId);
    else if (type === 'inv') eq = stateCotizador.inversores.find(e => e.id === eqId);
    else if (type === 'bat') eq = stateCotizador.baterias.find(e => e.id === eqId);
    else if (type === 'mat') eq = stateCotizador.materiales.find(e => e.id === eqId);
    else if (type === 'prod') eq = stateCotizador.productos.find(e => e.id === eqId);
    else if (type === 'ser') eq = stateCotizador.servicios.find(e => e.id === eqId);

    if (!eq) return;

    if (!stateCotizador.items) stateCotizador.items = [];

    stateCotizador.items.push({
        id: crypto.randomUUID(),
        equipo_id: eq.id,
        categoria: eq.categoria,
        nombre: `${eq.marca || ''} ${eq.modelo}`.trim(),
        cantidad: qty,
        precio_unitario: eq.costo,
        iva: !!eq.iva,
        subtotal: qty * eq.costo,
        isAuto: false
    });

    recalcularPotenciaPico();
    renderBOMTable();
    actualizarPreciosTabla();
    actualizarCardsDimensionamiento();

    // Limpiar selección/cantidad para seguir agregando rápido
    const selectExtra = document.getElementById('extra-item-id');
    if (selectExtra) selectExtra.value = '';
    const qtyInput = document.getElementById('extra-item-qty');
    if (qtyInput) qtyInput.value = '1';
}

function updateItemQty(id, val) {
    const item = stateCotizador.items.find(i => i.id === id);
    if (!item) return;
    const qty = parseFloat(val);
    if (isNaN(qty) || qty <= 0) return;
    item.cantidad = qty;
    item.subtotal = qty * item.precio_unitario;
    
    recalcularPotenciaPico();
    actualizarPreciosTabla();
    actualizarCardsDimensionamiento();
}

function escCot(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function getBOMTableHTML(mode = 'solar') {
    const margen = stateCotizador.config.margen || 0;
    const items = stateCotizador.items || [];
    const total = items.reduce((s, i) => s + pvItem(i) * (Number(i.cantidad) || 0), 0);
    const totalIva = items.reduce((s, i) => s + (i.iva ? Math.round(pvItem(i) * (Number(i.cantidad) || 0) * 0.19) : 0), 0);
    const hasFinalPrice = items.some(i => Number(i.precio_final) > 0);

    if (mode === 'suministro') {
        return `<table class="w-full min-w-[900px] text-left table-fixed">
            <colgroup>
                <col style="width: 132px">
                <col>
                <col style="width: 92px">
                <col style="width: 156px">
                <col style="width: 118px">
                <col style="width: 132px">
                <col style="width: 80px">
            </colgroup>
            <thead class="text-[11px] uppercase tracking-wider text-on-surface-variant bg-surface-container border-b border-outline-variant/20">
                <tr>
                    <th class="pl-5 pr-2.5 py-3.5">Categoría</th>
                    <th class="px-3 py-3.5">Ítem</th>
                    <th class="px-2 py-3.5 text-right">Cantidad</th>
                    <th class="px-3 py-3.5 text-right">Precio venta</th>
                    <th class="px-2.5 py-3.5 text-right">IVA (19%)</th>
                    <th class="px-3 py-3.5 text-right">Subtotal</th>
                    <th class="pl-2 pr-5 py-3.5 text-center">Acción</th>
                </tr>
            </thead>
            <tbody>
                ${items.map(it => {
                    const precioVenta = pvItem(it);
                    const subLinea = precioVenta * (Number(it.cantidad) || 0);
                    const ivaLinea = it.iva ? Math.round(subLinea * 0.19) : 0;
                    const override = Number(it.precio_final) > 0;
                    return `<tr draggable="true" ondragstart="dragItem(event, '${it.id}')" ondragover="allowDrop(event)" ondrop="dropItem(event, '${it.id}')" ondragend="dragEnd(event)" class="border-b border-outline-variant/10 hover:bg-surface-container/50 transition-colors cursor-move">
                        <td class="pl-5 pr-2.5 py-3.5 text-xs font-medium text-on-surface-variant capitalize align-middle whitespace-nowrap">
                            <span class="material-symbols-outlined text-[15px] align-middle mr-1 cursor-grab active:cursor-grabbing text-on-surface-variant/50">drag_indicator</span>${escCot(etiquetaCategoriaCotizador(it.categoria, it.equipo_id))}
                        </td>
                        <td class="px-3 py-3.5 font-label-bold align-middle">
                            <div class="text-sm text-on-surface break-words leading-snug">${escCot(it.nombre)}${it.iva ? '<span class="ml-2 inline-block text-[10px] font-semibold text-primary bg-primary/10 px-1.5 py-0.5 rounded">IVA 19%</span>' : ''}</div>
                        </td>
                        <td class="px-2 py-3.5 text-right align-middle">
                            <input type="number" class="sq-input !py-1.5 !px-2 w-full text-right text-sm tabular-nums" value="${it.cantidad}" min="0.1" step="any" onchange="updateItemQty('${it.id}', this.value)">
                        </td>
                        <td class="px-3 py-3.5 text-right align-middle">
                            <div class="flex items-center justify-end gap-1.5">
                                <input type="number" class="sq-input !py-1.5 !px-2.5 w-full min-w-0 flex-1 text-right text-sm tabular-nums ${override ? 'border-primary text-primary font-label-bold' : 'text-primary'}" value="${precioVenta}" min="1" step="1" onchange="setItemPrecioFinal('${it.id}', this.value)" title="${override ? 'Precio final editado. Cambie o borre el valor para volver al margen' : 'Precio sugerido = costo + margen ' + margen + '%. Puede escribir uno diferente'}">
                                ${override ? `<button onclick="setItemPrecioFinal('${it.id}', '')" class="text-on-surface-variant hover:text-primary transition-colors flex-shrink-0" title="Restaurar precio con margen del ${margen}%"><span class="material-symbols-outlined text-[16px]">restart_alt</span></button>` : ''}
                            </div>
                            ${override ? '<div class="text-[9px] uppercase tracking-wider text-primary mt-1">Precio final</div>' : ''}
                        </td>
                        <td class="px-2.5 py-3.5 text-right text-xs align-middle whitespace-nowrap tabular-nums">${it.iva ? `<span class="text-on-surface font-medium">${formatCurrency(ivaLinea)}</span>` : '<span class="text-on-surface-variant/50">Exento</span>'}</td>
                        <td class="px-3 py-3.5 text-right text-primary font-label-bold align-middle whitespace-nowrap tabular-nums">${formatCurrency(subLinea)}</td>
                        <td class="pl-2 pr-5 py-3.5 text-center align-middle whitespace-nowrap">
                            <div class="flex items-center justify-center gap-1">
                                ${it.equipo_id ? `<button type="button" onclick="openEditarProductoDesdeCotizador(${it.equipo_id}, '${it.id}')" class="text-on-surface-variant hover:text-primary transition-colors p-1 rounded hover:bg-surface-container-highest" title="Editar este producto en el inventario"><span class="material-symbols-outlined text-[18px]">edit</span></button>` : ''}
                                <button onclick="removeItem('${it.id}')" class="text-on-surface-variant hover:text-error transition-colors p-1 rounded hover:bg-surface-container-highest" title="Quitar de la cotización"><span class="material-symbols-outlined text-[18px]">close</span></button>
                            </div>
                        </td>
                    </tr>`;
                }).join('')}
            </tbody>
            <tfoot class="bg-surface-container-highest font-label-bold">
                <tr>
                    <td colspan="4" class="px-3 py-4 text-right text-xs uppercase tracking-wider text-on-surface-variant">SUBTOTAL VENTA ${hasFinalPrice ? '(con precios finales editados)' : '(con margen ' + margen + '%)'}</td>
                    <td id="bom-total-iva" class="px-2.5 py-4 text-right text-sm text-on-surface whitespace-nowrap tabular-nums">${formatCurrency(totalIva)}</td>
                    <td class="px-3 py-4 text-right text-lg text-primary whitespace-nowrap tabular-nums">${formatCurrency(total)}</td>
                    <td></td>
                </tr>
            </tfoot>
        </table>`;
    }

    return `<table class="w-full min-w-[960px] text-left table-fixed">
        <colgroup>
            <col style="width: 126px">
            <col>
            <col style="width: 86px">
            <col style="width: 116px">
            <col style="width: 148px">
            <col style="width: 114px">
            <col style="width: 122px">
            <col style="width: 76px">
        </colgroup>
        <thead class="text-[11px] uppercase tracking-wider text-on-surface-variant bg-surface-container border-b border-outline-variant/20">
            <tr>
                <th class="pl-5 pr-2.5 py-3.5">Categoría</th>
                <th class="px-3 py-3.5">Ítem</th>
                <th class="px-2 py-3.5 text-right">Cant.</th>
                <th class="px-2.5 py-3.5 text-right">Costo</th>
                <th class="px-2.5 py-3.5 text-right">Precio Venta</th>
                <th class="px-2.5 py-3.5 text-right">IVA (19%)</th>
                <th class="px-3 py-3.5 text-right">Subtotal</th>
                <th class="pl-2 pr-5 py-3.5 text-center">Acción</th>
            </tr>
        </thead>
        <tbody>
            ${items.map(it => {
                const hasIva = !!it.iva;
                const precioVenta = pvItem(it);
                const subLinea = precioVenta * (Number(it.cantidad) || 0);
                const ivaLinea = hasIva ? Math.round(subLinea * 0.19) : 0;
                const override = Number(it.precio_final) > 0;

                const cat = (it.categoria || '').toLowerCase();
                let options = [];
                if (cat === 'panel' || cat === 'paneles solares') options = stateCotizador.paneles;
                else if (cat === 'inversor' || cat === 'inversores') options = stateCotizador.inversores;
                else if (cat === 'bateria' || cat === 'baterías') options = stateCotizador.baterias;
                else if (cat === 'estructura' || cat === 'materiales') options = stateCotizador.materiales;
                else if (cat === 'producto' || cat === 'productos') options = stateCotizador.productos;
                else if (cat === 'servicio' || cat === 'servicios') options = stateCotizador.servicios;

                let nombreHtml = `<div class="text-sm font-label-bold text-on-surface break-words leading-snug">${escCot(it.nombre)}</div>`;
                let selectedOptName = '';
                if (options && options.length > 0) {
                    const matchedOpt = options.find(opt => Number(opt.id) === Number(it.equipo_id));
                    if (matchedOpt) {
                        selectedOptName = `${matchedOpt.marca || ''} ${matchedOpt.modelo}`.trim();
                    }
                    let optsHtml = '';
                    if (!matchedOpt && it.nombre) {
                        optsHtml += `<option value="" selected>${escCot(it.nombre)}</option>`;
                    }
                    options.forEach(opt => {
                        const isSelected = Number(opt.id) === Number(it.equipo_id) ? 'selected' : '';
                        const optName = `${opt.marca || ''} ${opt.modelo}`.trim();
                        optsHtml += `<option value="${opt.id}" ${isSelected}>${escCot(optName)}</option>`;
                    });
                    nombreHtml = `<select class="sq-input !py-2 !pl-3 !pr-8 text-sm w-full max-w-none truncate" title="${escCot(it.nombre)}" onchange="changeItemEquipo('${it.id}', this.value)">${optsHtml}</select>`;
                    if (matchedOpt && selectedOptName && selectedOptName !== String(it.nombre || '').trim()) {
                        nombreHtml += `<div class="mt-1 text-xs text-on-surface-variant break-words">${escCot(it.nombre)}</div>`;
                    }
                }

                return `
                <tr draggable="true" ondragstart="dragItem(event, '${it.id}')" ondragover="allowDrop(event)" ondrop="dropItem(event, '${it.id}')" ondragend="dragEnd(event)" class="border-b border-outline-variant/10 hover:bg-surface-container/50 transition-colors cursor-move">
                    <td class="pl-5 pr-2.5 py-3.5 text-xs font-medium text-on-surface-variant capitalize align-middle whitespace-nowrap">
                        <span class="material-symbols-outlined text-[15px] align-middle mr-1 cursor-grab active:cursor-grabbing text-on-surface-variant/50">drag_indicator</span>${escCot(etiquetaCategoriaCotizador(it.categoria, it.equipo_id))}
                    </td>
                    <td class="px-3 py-3.5 align-middle whitespace-normal">
                        <div class="w-full">${nombreHtml}</div>
                        ${hasIva ? '<span class="inline-block mt-1.5 text-[10px] font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded">IVA 19%</span>' : ''}
                    </td>
                    <td class="px-2 py-3.5 text-right align-middle">
                        <input type="number" class="sq-input !py-2 !px-2 w-full text-right text-sm tabular-nums" value="${it.cantidad}" min="0.1" step="any" onchange="updateItemQty('${it.id}', this.value)">
                    </td>
                    <td class="px-3 py-3.5 text-right text-sm text-on-surface-variant align-middle whitespace-nowrap tabular-nums">${formatCurrency(it.precio_unitario)}</td>
                    <td class="px-3 py-3.5 text-right align-middle">
                        <div class="flex items-center justify-end gap-1.5">
                            <input type="number" class="sq-input !py-2 !px-2.5 w-full min-w-0 flex-1 text-right text-sm tabular-nums ${override ? 'border-primary text-primary font-label-bold' : 'text-primary'}" value="${precioVenta}" min="1" step="1" onchange="setItemPrecioFinal('${it.id}', this.value)" title="${override ? 'Precio final editado. Cambie o borre el valor para volver al margen' : 'Precio sugerido = costo + margen ' + margen + '%. Puede escribir uno diferente'}">
                            ${override ? `<button onclick="setItemPrecioFinal('${it.id}', '')" class="text-on-surface-variant hover:text-primary transition-colors flex-shrink-0" title="Restaurar precio con margen del ${margen}%"><span class="material-symbols-outlined text-[16px]">restart_alt</span></button>` : ''}
                        </div>
                        ${override ? '<div class="text-[9px] uppercase tracking-wider text-primary mt-1">Precio final</div>' : ''}
                    </td>
                    <td class="px-2.5 py-3.5 text-right text-xs align-middle whitespace-nowrap tabular-nums">${hasIva ? `<span class="text-on-surface font-medium">${formatCurrency(ivaLinea)}</span>` : '<span class="text-on-surface-variant/50">Exento</span>'}</td>
                    <td class="px-3 py-3.5 text-right text-sm text-primary font-label-bold align-middle whitespace-nowrap tabular-nums">${formatCurrency(subLinea)}</td>
                    <td class="pl-2 pr-5 py-3.5 text-center align-middle whitespace-nowrap">
                        <div class="flex items-center justify-center gap-1">
                            ${it.equipo_id ? `<button type="button" onclick="openEditarProductoDesdeCotizador(${it.equipo_id}, '${it.id}')" class="text-on-surface-variant hover:text-primary transition-colors p-1 rounded hover:bg-surface-container-highest" title="Editar este producto en el inventario"><span class="material-symbols-outlined text-[18px]">edit</span></button>` : ''}
                            <button onclick="removeItem('${it.id}')" class="text-on-surface-variant hover:text-error transition-colors p-1 rounded hover:bg-surface-container-highest" title="Quitar de la cotización">
                                <span class="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>
                    </td>
                </tr>`;
            }).join('')}
        </tbody>
        <tfoot class="bg-surface-container-highest font-label-bold">
            <tr>
                <td colspan="5" class="px-3 py-4 text-right text-xs uppercase tracking-wider text-on-surface-variant">SUBTOTAL VENTA ${hasFinalPrice ? '(con precios finales editados)' : '(Costo + Margen ' + margen + '%)'}</td>
                <td id="bom-total-iva" class="px-2.5 py-4 text-right text-sm text-on-surface whitespace-nowrap tabular-nums">${formatCurrency(totalIva)}</td>
                <td class="px-3 py-4 text-right text-lg text-primary whitespace-nowrap tabular-nums">${formatCurrency(total)}</td>
                <td></td>
            </tr>
        </tfoot>
    </table>`;
}

function renderBOMTable() {
    const wrapper = document.getElementById('bom-table-wrapper');
    if (!wrapper) return false;
    const mode = stateCotizador.tipoPropuesta === 'suministro' ? 'suministro' : 'solar';
    wrapper.innerHTML = getBOMTableHTML(mode);
    return true;
}

// ═══ Etiquetas de categoría ═══
// Traduce la categoría del ítem a la misma etiqueta que usa el módulo de
// inventario (p. ej. 'estructura' → 'Materiales'). Si el ítem referencia un
// equipo del inventario, se usa la categoría ACTUAL de ese equipo para que
// los ítems guardados antes de una reclasificación muestren la categoría vigente.
function etiquetaCategoriaCotizador(cat, equipoId) {
    if (equipoId) {
        const listas = [stateCotizador.paneles, stateCotizador.inversores, stateCotizador.baterias,
                        stateCotizador.materiales, stateCotizador.productos, stateCotizador.servicios];
        for (const lista of listas) {
            const eq = (lista || []).find(e => Number(e.id) === Number(equipoId));
            if (eq) { cat = eq.categoria; break; }
        }
    }
    const etiquetas = {
        panel: 'Paneles', inversor: 'Inversores', bateria: 'Baterías',
        estructura: 'Materiales', producto: 'Productos', servicio: 'Servicios'
    };
    return etiquetas[(cat || '').toLowerCase()] || cat || '';
}

// ═══ Precio de venta unitario ═══
// Si el ítem tiene precio_final (editado en el paso 2), ese manda;
// si no, se deriva del costo del inventario + margen comercial global.
function pvItem(it) {
    const pf = Number(it.precio_final);
    if (pf > 0) return Math.round(pf);
    const margen = stateCotizador.config.margen || 0;
    return Math.round((Number(it.precio_unitario) || 0) * (1 + margen / 100));
}

function setItemPrecioFinal(id, val) {
    const item = stateCotizador.items.find(i => i.id === id);
    if (!item) return;
    const n = parseFloat(val);
    if (isNaN(n) || n <= 0) {
        item.precio_final = null;
        showToast('Precio restaurado: costo + margen', 'info');
    } else {
        item.precio_final = Math.round(n);
    }
    actualizarPreciosTabla();
}

function changeItemEquipo(itemId, newEquipoId) {
    const item = stateCotizador.items.find(i => i.id === itemId);
    if (!item) return;
    const cat = (item.categoria || '').toLowerCase();
    let options = [];
    if (cat === 'panel' || cat === 'paneles solares') options = stateCotizador.paneles;
    else if (cat === 'inversor' || cat === 'inversores') options = stateCotizador.inversores;
    else if (cat === 'bateria' || cat === 'baterías') options = stateCotizador.baterias;
    else if (cat === 'estructura' || cat === 'materiales') options = stateCotizador.materiales;
    else if (cat === 'producto' || cat === 'productos') options = stateCotizador.productos;
    else if (cat === 'servicio' || cat === 'servicios') options = stateCotizador.servicios;

    const newEq = options.find(o => o.id === parseInt(newEquipoId));
    if (newEq) {
        item.equipo_id = newEq.id;
        item.nombre = `${newEq.marca || ''} ${newEq.modelo}`.trim();
        item.precio_unitario = newEq.costo;
        item.iva = !!newEq.iva;
        item.subtotal = item.cantidad * newEq.costo;
        item.precio_final = null; // el costo cambió: se descarta el precio final editado

        recalcularPotenciaPico();
        renderBOMTable();
        actualizarPreciosTabla();
        actualizarCardsDimensionamiento();
    }
}

function removeItem(id) {
    if (id.startsWith('auto-')) {
        if (!stateCotizador.removedAutoItems) stateCotizador.removedAutoItems = [];
        stateCotizador.removedAutoItems.push(id);
    }
    stateCotizador.items = stateCotizador.items.filter(i => i.id !== id);
    
    recalcularPotenciaPico();
    renderBOMTable();
    actualizarPreciosTabla();
    actualizarCardsDimensionamiento();
}

function recalcularPotenciaPico() {
    if (!stateCotizador.dimensionamiento || !stateCotizador.items) return;
    let totalPaneles = 0;
    let potenciaTotalWp = 0;
    let hasPanels = false;
    
    stateCotizador.items.forEach(item => {
        const categoria = String(item.categoria || '').trim().toLowerCase();
        if (categoria === 'panel' || categoria === 'paneles solares') {
            hasPanels = true;
            const cantidad = parseFloat(item.cantidad) || 0;
            totalPaneles += cantidad;
            const panelObj = stateCotizador.paneles.find(p => p.id === item.equipo_id);
            if (panelObj && panelObj.potencia_wp) {
                potenciaTotalWp += (cantidad * parseFloat(panelObj.potencia_wp));
            }
        }
    });
    
    if (hasPanels) {
        stateCotizador.dimensionamiento.num_paneles = totalPaneles;
        // Solo actualizamos la potencia pico si el cálculo da un valor válido
        if (potenciaTotalWp > 0) {
            stateCotizador.dimensionamiento.potencia_kwp = parseFloat((potenciaTotalWp / 1000).toFixed(2));

            // Mantener producción y ahorro sincronizados con la cantidad o el
            // panel elegido en el paso técnico. Antes sólo se actualizaba la
            // potencia pico y el análisis podía terminar guardando producción
            // mensual en cero.
            const cliente = stateCotizador.clienteSelected || {};
            const hsp = parseFloat(stateCotizador.dimensionamiento.hsp)
                || parseFloat(cliente.hsp)
                || 4.2;
            const eficiencia = parseFloat(stateCotizador.dimensionamiento.eficiencia_usada) || 0.82;
            const produccionDiaria = Math.round(potenciaTotalWp * hsp * eficiencia / 1000 * 100) / 100;
            stateCotizador.dimensionamiento.hsp = hsp;
            stateCotizador.dimensionamiento.eficiencia_usada = eficiencia;
            stateCotizador.dimensionamiento.produccion_diaria_kwh = produccionDiaria;
            stateCotizador.dimensionamiento.produccion_mensual_kwh = Math.round(produccionDiaria * 30 * 100) / 100;
        }
    } else {
        stateCotizador.dimensionamiento.num_paneles = 0;
        stateCotizador.dimensionamiento.produccion_diaria_kwh = 0;
        stateCotizador.dimensionamiento.produccion_mensual_kwh = 0;
    }
}

function updateStep2Margen(val) {
    stateCotizador.config.margen = parseFloat(val);
    document.getElementById('dim-margen-val').textContent = val + '%';
    // Solo actualizar los precios de la tabla, no re-renderizar todo el paso
    actualizarPreciosTabla();
}

function actualizarCardsDimensionamiento() {
    const d = stateCotizador.dimensionamiento;
    if (!d) return;
    const elPot = document.getElementById('card-potencia-val');
    if (elPot) elPot.innerHTML = `${d.potencia_kwp || 0} <span class="text-xl">kWp</span>`;
    const elPan = document.getElementById('card-paneles-val');
    if (elPan) elPan.innerHTML = `${d.num_paneles || 0} <span class="text-xl">Und</span>`;
    const elProd = document.getElementById('card-produccion-val');
    if (elProd) elProd.innerHTML = `${formatNumber(d.produccion_mensual_kwh)} <span class="text-lg">kWh</span>`;
    const elArea = document.getElementById('card-area-val');
    if (elArea) elArea.innerHTML = `${d.area_requerida_m2 || 0} <span class="text-lg">m²</span>`;
    const elPeso = document.getElementById('card-peso-val');
    if (elPeso) elPeso.innerHTML = `Área · ${d.peso_total_kg || 0} kg`;
    const elCob = document.getElementById('card-cobertura-val');
    if (elCob) elCob.textContent = `${d.cobertura_pct || 0}%`;
}

function actualizarPreciosTabla() {
    const margen = stateCotizador.config.margen || 0;
    const rows = document.querySelectorAll('#step-container tbody tr');
    rows.forEach(row => {
        // Encontrar el input de cantidad para obtener el ID del item
        const qtyInput = row.querySelector('input[type="number"][onchange^="updateItemQty"]');
        if (!qtyInput) return;

        // Extraer el ID del item del atributo onchange
        const match = qtyInput.getAttribute('onchange').match(/updateItemQty\('([^']+)'/);
        if (!match) return;
        const id = match[1];
        const item = stateCotizador.items.find(i => i.id === id);
        if (!item) return;

        const precioVenta = pvItem(item);
        const override = Number(item.precio_final) > 0;

        // Actualizar el campo de precio final si no es el input actualmente enfocado
        const priceInput = row.querySelector('input[type="number"][onchange^="setItemPrecioFinal"]');
        if (priceInput && document.activeElement !== priceInput) {
            priceInput.value = precioVenta;
            if (override) {
                priceInput.classList.add('border-primary', 'text-primary', 'font-label-bold');
            } else {
                priceInput.classList.remove('border-primary', 'text-primary', 'font-label-bold');
            }
        }

        // Actualizar el IVA y el subtotal (antepenúltima y penúltima celda de datos)
        const subLinea = precioVenta * (Number(item.cantidad) || 0);
        const ivaLinea = item.iva ? Math.round(subLinea * 0.19) : 0;
        const cells = row.querySelectorAll('td');
        if (cells.length >= 4) {
            const ivaCell = cells[cells.length - 3];
            ivaCell.innerHTML = item.iva ? `<span class="text-on-surface font-medium">${formatCurrency(ivaLinea)}</span>` : '<span class="text-on-surface-variant/50">Exento</span>';
            const subtotalCell = cells[cells.length - 2];
            subtotalCell.innerHTML = formatCurrency(subLinea);
        }
    });

    // Actualizar el total del tfoot
    const tfoot = document.querySelector('#step-container tfoot');
    if (tfoot) {
        const total = (stateCotizador.items || []).reduce((s, i) => s + pvItem(i) * (Number(i.cantidad) || 0), 0);
        const totalIva = (stateCotizador.items || []).reduce((s, i) => s + (i.iva ? Math.round(pvItem(i) * (Number(i.cantidad) || 0) * 0.19) : 0), 0);
        const subtotalLabelCell = tfoot.querySelector('td[colspan]');
        if (subtotalLabelCell) {
            const hasFinalPrice = (stateCotizador.items || []).some(i => Number(i.precio_final) > 0);
            subtotalLabelCell.innerHTML = `SUBTOTAL VENTA ${hasFinalPrice ? '(con precios finales editados)' : '(Costo + Margen ' + margen + '%)'}`;
        }
        const totalIvaCell = document.getElementById('bom-total-iva');
        if (totalIvaCell) {
            totalIvaCell.innerHTML = formatCurrency(totalIva);
        }
        const totalValorCell = tfoot.querySelector('td.text-lg.text-primary, td.text-primary.text-lg');
        if (totalValorCell) {
            totalValorCell.innerHTML = formatCurrency(total);
        }
    }
}

async function openCrearProductoCotizador(defaultCat = 'producto') {
    openEquipoModal(null, async (nuevoEquipo) => {
        // 1. Recargar catálogo completo de inventario en el cotizador
        await cargarListasEquipos();

        // Determinar prefijo según categoría
        const prefijos = {
            panel: 'pan',
            inversor: 'inv',
            bateria: 'bat',
            producto: 'prod',
            estructura: 'mat',
            servicio: 'ser'
        };
        const prefijo = prefijos[nuevoEquipo.categoria] || 'prod';
        const itemVal = `${prefijo}-${nuevoEquipo.id}`;

        // 2. Re-renderizar el paso 2 para actualizar todos los selectores
        if (stateCotizador.step === 2) {
            renderStep();

            // 3. Seleccionar automáticamente el nuevo producto en el dropdown
            setTimeout(() => {
                const selectExtra = document.getElementById('extra-item-id');
                if (selectExtra) {
                    selectExtra.value = itemVal;
                    selectExtra.focus();
                    selectExtra.classList.add('border-primary');
                    setTimeout(() => selectExtra.classList.remove('border-primary'), 3000);
                }

                // Si es un panel o inversor, también dejarlo disponible / seleccionado en dimensionamiento
                if (nuevoEquipo.categoria === 'panel') {
                    const selPanel = document.getElementById('dim-panel');
                    if (selPanel) {
                        selPanel.value = nuevoEquipo.id;
                        triggerDimensionamiento();
                    }
                } else if (nuevoEquipo.categoria === 'inversor') {
                    const selInv = document.getElementById('dim-inversor');
                    if (selInv) {
                        selInv.value = nuevoEquipo.id;
                        triggerDimensionamiento();
                    }
                }
            }, 60);
        }

        const nombreMostrado = (nuevoEquipo.marca ? nuevoEquipo.marca + ' ' : '') + (nuevoEquipo.modelo || 'Producto');
        showToast(`Producto "${nombreMostrado}" guardado en inventario y disponible en la cotización`, 'success');
    }, defaultCat);
}

async function openEditarProductoDesdeCotizador(equipoId, itemId = null) {
    if (!equipoId) return;
    openEquipoModal(equipoId, async (updatedEq) => {
        // 1. Recargar catálogo completo de inventario en el cotizador
        await cargarListasEquipos();

        // 2. Actualizar el ítem en la cotización si existe
        if (itemId) {
            const item = (stateCotizador.items || []).find(i => i.id === itemId);
            if (item) {
                item.nombre = `${updatedEq.marca ? updatedEq.marca + ' ' : ''}${updatedEq.modelo}`.trim();
                item.precio_unitario = Number(updatedEq.costo) || 0;
                item.iva = !!updatedEq.iva;
                item.subtotal = (Number(item.cantidad) || 0) * item.precio_unitario;
            }
        } else {
            (stateCotizador.items || []).forEach(item => {
                if (Number(item.equipo_id) === Number(equipoId)) {
                    item.nombre = `${updatedEq.marca ? updatedEq.marca + ' ' : ''}${updatedEq.modelo}`.trim();
                    item.precio_unitario = Number(updatedEq.costo) || 0;
                    item.iva = !!updatedEq.iva;
                    item.subtotal = (Number(item.cantidad) || 0) * item.precio_unitario;
                }
            });
        }

        // 3. Si se editó el panel o inversor principal del dimensionamiento, sincronizar
        if (stateCotizador.dimensionamiento) {
            if (stateCotizador.dimensionamiento.panel && Number(stateCotizador.dimensionamiento.panel.id) === Number(equipoId)) {
                stateCotizador.dimensionamiento.panel.marca = updatedEq.marca;
                stateCotizador.dimensionamiento.panel.modelo = updatedEq.modelo;
                stateCotizador.dimensionamiento.panel.costo = Number(updatedEq.costo) || 0;
                stateCotizador.dimensionamiento.panel.potencia_wp = Number(updatedEq.potencia_wp) || stateCotizador.dimensionamiento.panel.potencia_wp;
                await triggerDimensionamiento();
                return;
            } else if (stateCotizador.dimensionamiento.inversor_sugerido && Number(stateCotizador.dimensionamiento.inversor_sugerido.id) === Number(equipoId)) {
                stateCotizador.dimensionamiento.inversor_sugerido.marca = updatedEq.marca;
                stateCotizador.dimensionamiento.inversor_sugerido.modelo = updatedEq.modelo;
                stateCotizador.dimensionamiento.inversor_sugerido.costo = Number(updatedEq.costo) || 0;
                stateCotizador.dimensionamiento.inversor_sugerido.potencia_kw = Number(updatedEq.potencia_kw) || stateCotizador.dimensionamiento.inversor_sugerido.potencia_kw;
                await triggerDimensionamiento();
                return;
            }
        }

        recalcularPotenciaPico();
        if (stateCotizador.step === 2) {
            renderBOMTable();
            actualizarPreciosTabla();
            actualizarCardsDimensionamiento();
        } else {
            renderStep();
        }
        showToast(`Producto "${updatedEq.marca ? updatedEq.marca + ' ' : ''}${updatedEq.modelo}" actualizado con éxito`, 'success');
    });
}

function onChangeExtraItem(val, btnId = 'btn-edit-extra-item') {
    if (val === '__nuevo_item__') {
        openCrearProductoCotizador();
        const select = document.getElementById('extra-item-id');
        if (select) select.value = '';
        return;
    }
    const btnEdit = document.getElementById(btnId);
    if (btnEdit) {
        if (val && val.includes('-')) {
            btnEdit.classList.remove('hidden');
        } else {
            btnEdit.classList.add('hidden');
        }
    }
}

function editarItemExtraSeleccionado(selectId = 'extra-item-id') {
    const el = document.getElementById(selectId);
    if (!el || !el.value) return;
    const parts = el.value.split('-');
    if (parts.length >= 2) {
        const eqId = parseInt(parts[1]);
        if (eqId) openEditarProductoDesdeCotizador(eqId);
    }
}

function toggleCronogramaSuministro(incluir) {
    if (incluir) {
        if (!stateCotizador.cronograma || stateCotizador.cronograma.length === 0) {
            const base_date = addBusinessDays(new Date(), 3);
            stateCotizador.cronograma = [
                { fecha_inicio: addBusinessDays(base_date, 0), fecha_fin: addBusinessDays(base_date, 1), actividad: 'Aprobación de orden de compra y anticipo', completado: false },
                { fecha_inicio: addBusinessDays(base_date, 2), fecha_fin: addBusinessDays(base_date, 4), actividad: 'Alistamiento y despacho de productos / equipos', completado: false },
                { fecha_inicio: addBusinessDays(base_date, 5), fecha_fin: addBusinessDays(base_date, 7), actividad: 'Entrega, instalación o prestación del servicio', completado: false },
                { fecha_inicio: addBusinessDays(base_date, 8), fecha_fin: addBusinessDays(base_date, 8), actividad: 'Pruebas, entrega a satisfacción y liquidación', completado: false }
            ];
        }
        showToast('Cronograma de trabajo activado', 'info');
    } else {
        stateCotizador.cronograma = [];
        showToast('Cronograma de trabajo removido', 'info');
    }
    renderStep();
}

async function prepareAndGoToStep3() {
    if (!stateCotizador.items || stateCotizador.items.length === 0) {
        return showToast('No hay ítems en la cotización', 'error');
    }
    await calculateFinances();
    goToStep(3);
}

async function calculateFinances() {
    recalcularPotenciaPico();
    const d = stateCotizador.dimensionamiento;
    const c = stateCotizador.clienteSelected;
    const conf = stateCotizador.config;

    if (stateCotizador.tipoPropuesta === 'suministro') {
        const subtotal = stateCotizador.items.reduce((sum, item) => sum + item.subtotal, 0);
        // Total de venta respetando precios finales editados por ítem
        const subtotalVenta = stateCotizador.items.reduce((s, i) => s + pvItem(i) * (Number(i.cantidad) || 0), 0);
        const montoMargen = subtotalVenta - subtotal;
        const subtotalConMargen = subtotalVenta;
        const subtotalIvaVenta = stateCotizador.items.filter(item => !!item.iva).reduce((s, i) => s + pvItem(i) * (Number(i.cantidad) || 0), 0);
        const montoIva = Math.round(subtotalIvaVenta * 0.19);
        const totalConIva = subtotalConMargen + montoIva;
        stateCotizador.financiero = {
            subtotal, margen: conf.margen, montoMargen, subtotalConMargen, montoIva,
            ivaPct: 19, totalConIva, total_inversion: totalConIva,
            escenario_1: { titulo: 'Suministro de productos y servicios', ahorro_mensual: 0, ahorro_anual: 0, roi_meses: 0, roi_anos: 0 },
            escenario_2: { titulo: 'Suministro de productos y servicios', deduccion_renta: 0, beneficio_fiscal: 0, inversion_neta: totalConIva, ahorro_mensual: 0, ahorro_anual: 0, roi_meses: 0, roi_anos: 0 },
            resumen_25_anos: { inversion_inicial: totalConIva, ahorro_neto_25: 0, roi_total_pct: 0 },
            simulacion_excedentes: { precio_excedente_kwh: 0, kwh_autoconsumo_mes: 0, kwh_excedentes_mes: 0, ahorro_autoconsumo_mes: 0, ingreso_excedentes_mes: 0, beneficio_total_mes: 0, beneficio_total_anual: 0 },
            proyeccion: []
        };
        return;
    }

    // Default excedentes to 30% of commercial cost if not set manually
    const costoKwh = parseFloat(c.costo_kwh ?? c.cliente_costo_kwh) || 0;
    if (!conf.exc || conf.exc === 0) {
        conf.exc = Math.round(costoKwh * 0.30);
    }

    // Calculate Subtotal (cost of all items)
    const subtotal = stateCotizador.items.reduce((sum, item) => sum + item.subtotal, 0);
    // Total de venta respetando precios finales editados por ítem
    const subtotalVenta = stateCotizador.items.reduce((s, i) => s + pvItem(i) * (Number(i.cantidad) || 0), 0);
    const montoMargen = subtotalVenta - subtotal;
    const subtotalConMargen = subtotalVenta;
    // IVA on items that have IVA
    const iva_items = stateCotizador.items.filter(i => !!i.iva);
    const subtotalIvaVenta = iva_items.reduce((s, i) => s + pvItem(i) * (Number(i.cantidad) || 0), 0);
    const montoIva = Math.round(subtotalIvaVenta * 0.19);
    const totalConIva = subtotalConMargen + montoIva;

    // Call API with totalConIva as the investment
    try {
        const payload = {
            produccion_mensual_kwh: d.produccion_mensual_kwh,
            consumo_mensual_kwh: c.consumo_mensual_kwh,
            costo_kwh: costoKwh,
            total_inversion: totalConIva,
            deduccion_renta_pct: conf.deduccion,
            degradacion_anual_pct: conf.degradacion,
            inflacion_tarifa_pct: conf.inflacion,
            aom_anual: totalConIva * (conf.aom / 100),
            aom_incremento_pct: conf.aom_inc,
            pct_autoconsumo: conf.auto,
            precio_excedente_kwh: conf.exc
        };
        const res = await API.post('/cotizaciones/calcular-financiero', payload);
        stateCotizador.financiero = {
            subtotal,
            margen: conf.margen,
            montoMargen,
            subtotalConMargen,
            montoIva,
            ivaPct: 19,
            totalConIva,
            total_inversion: totalConIva,
            ...res
        };
    } catch (e) {
        showToast(e.message, 'error');
    }
}

function renderStep3Suministro(container) {
    const f = stateCotizador.financiero;
    const c = stateCotizador.config;
    container.innerHTML = `
        <div class="p-8 lg:p-10 fade-in flex flex-col gap-8">
            <div><h2 class="font-headline-md text-on-surface">Resumen financiero del suministro</h2><p class="text-on-surface-variant mt-2">Revisa el margen comercial, el IVA aplicable y el valor total de la propuesta.</p></div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div class="bg-surface-container-low p-6 rounded-xl"><label class="sq-label">Margen comercial</label><input type="range" class="w-full accent-primary" min="0" max="50" step="1" value="${c.margen}" onchange="updateConfig('margen', this.value)"><div class="text-primary text-2xl font-label-bold mt-2">${c.margen}%</div></div>
                <div class="bg-surface-container-low p-6 rounded-xl"><div class="text-xs uppercase text-on-surface-variant">Subtotal con margen</div><div class="text-2xl font-label-bold text-on-surface mt-2">${formatCurrency(f.subtotalConMargen)}</div></div>
                <div class="bg-primary/10 p-6 rounded-xl border border-primary/30"><div class="text-xs uppercase text-on-surface-variant">Total de la propuesta</div><div class="text-3xl font-label-bold text-primary mt-2">${formatCurrency(f.total_inversion)}</div><div class="text-xs text-on-surface-variant mt-1">IVA incluido según los ítems marcados</div></div>
            </div>
            <div class="bg-surface-container-high rounded-xl p-6"><h3 class="font-headline-md text-on-surface mb-4">Detalle económico</h3><div class="flex justify-between border-b border-outline-variant/20 py-3"><span>Subtotal</span><strong>${formatCurrency(f.subtotal)}</strong></div><div class="flex justify-between border-b border-outline-variant/20 py-3"><span>Margen comercial</span><strong>${formatCurrency(f.montoMargen)}</strong></div><div class="flex justify-between border-b border-outline-variant/20 py-3"><span>IVA</span><strong>${formatCurrency(f.montoIva)}</strong></div><div class="flex justify-between pt-4 text-xl text-primary"><strong>TOTAL</strong><strong>${formatCurrency(f.total_inversion)}</strong></div></div>
            <div class="flex justify-between"><button onclick="goToStep(2)" class="sq-btn sq-btn-ghost">Atrás</button><button onclick="goToStep(4)" class="sq-btn sq-btn-primary">Generar Propuesta <span class="material-symbols-outlined">arrow_forward</span></button></div>
        </div>`;
}

function renderStep3(container) {
        if (stateCotizador.tipoPropuesta === 'suministro') {
            renderStep3Suministro(container);
            return;
        }
        const f = stateCotizador.financiero;
        const c = stateCotizador.config;

        container.innerHTML = `
        <div class="flex flex-col fade-in">
            <!-- Sección superior: Parámetros horizontales + Ley 1715 -->
            <div class="p-6 lg:p-8 bg-surface-container-low border-b border-outline-variant/20">
                <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 lg:gap-6 items-end">
                    <div>
                        <label class="sq-label flex justify-between">
                            Margen Comercial
                            <span class="text-primary">${c.margen}%</span>
                        </label>
                        <input type="range" class="w-full accent-primary" min="0" max="50" step="1" value="${c.margen}" onchange="updateConfig('margen', this.value)">
                    </div>
                    <div>
                        <label class="sq-label flex justify-between">
                            Deducción Ley 1715
                            <span class="text-primary">${c.deduccion}%</span>
                        </label>
                        <input type="range" class="w-full accent-primary" min="0" max="50" step="5" value="${c.deduccion}" onchange="updateConfig('deduccion', this.value)">
                    </div>
                    <div>
                        <label class="sq-label">Inflación Tarifa (%)</label>
                        <input type="number" step="0.1" class="sq-input" value="${c.inflacion}" onchange="updateConfig('inflacion', this.value)">
                    </div>
                    <div>
                        <label class="sq-label">Degradación Anual (%)</label>
                        <input type="number" step="0.01" class="sq-input" value="${c.degradacion}" onchange="updateConfig('degradacion', this.value)">
                    </div>
                    <div>
                        <label class="sq-label">Excedentes ($/kWh)</label>
                        <input type="number" step="1" class="sq-input" value="${c.exc}" onchange="updateConfig('exc', this.value)">
                    </div>
                </div>
                <div class="flex flex-wrap gap-6 mt-4 pt-4 border-t border-outline-variant/20">
                    <label class="flex items-center gap-3 cursor-pointer text-sm text-on-surface-variant hover:text-on-surface transition-colors">
                        <input type="checkbox" ${c.mostrar_precios_pdf !== false ? 'checked' : ''} onchange="updateConfig('mostrar_precios_pdf', this.checked ? true : false)" class="w-5 h-5 accent-primary rounded">
                        <span class="flex items-center gap-1.5"><span class="material-symbols-outlined text-[16px]">visibility</span> Incluir precios individuales en PDF</span>
                    </label>
                    <label class="flex items-center gap-3 cursor-pointer text-sm text-on-surface-variant hover:text-primary transition-colors ${c.incluir_ley1715 ? 'text-primary' : ''}">
                        <input type="checkbox" ${c.incluir_ley1715 ? 'checked' : ''} onchange="updateConfig('incluir_ley1715', this.checked)" class="w-5 h-5 accent-primary rounded">
                        <span class="flex items-center gap-1.5"><span class="material-symbols-outlined text-[16px]">account_balance</span> Incluir cálculo con Ley 1715 (Beneficio Fiscal)</span>
                    </label>
                </div>
            </div>

            <!-- Simulación Venta de Excedentes a la Red -->
            <div class="px-6 lg:px-8 pt-6">
                <div class="bg-surface-container-high p-6 rounded-xl border border-outline-variant/20">
                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
                        <div class="flex items-center gap-3">
                            <span class="material-symbols-outlined text-primary text-[32px]">currency_exchange</span>
                            <div>
                                <h3 class="font-headline-md text-on-surface text-lg">Simulación: Ahorro + Venta de Excedentes</h3>
                                <p class="text-xs text-on-surface-variant">Valor inyección a red: ~30% tarifa comercial (${formatCurrency(f.simulacion_excedentes?.precio_excedente_kwh || Math.round((stateCotizador.clienteSelected.costo_kwh||0) * 0.30))}/kWh)</p>
                            </div>
                        </div>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div class="bg-surface-container-low p-4 rounded-xl text-center border border-outline-variant/20">
                            <div class="text-[10px] text-on-surface-variant uppercase tracking-wider font-medium mb-1">⚡ Autoconsumo Directo</div>
                            <div class="font-label-bold text-on-surface text-base">${formatNumber(f.simulacion_excedentes?.kwh_autoconsumo_mes || 0)} kWh/mes</div>
                            <div class="text-xs text-success font-semibold mt-1">+${formatCurrency(f.simulacion_excedentes?.ahorro_autoconsumo_mes || 0)}/mes</div>
                        </div>
                        <div class="bg-surface-container-low p-4 rounded-xl text-center border border-outline-variant/20">
                            <div class="text-[10px] text-on-surface-variant uppercase tracking-wider font-medium mb-1">🔌 Excedentes Inyectados</div>
                            <div class="font-label-bold text-primary text-base">${formatNumber(f.simulacion_excedentes?.kwh_excedentes_mes || 0)} kWh/mes</div>
                            <div class="text-xs text-primary font-semibold mt-1">+${formatCurrency(f.simulacion_excedentes?.ingreso_excedentes_mes || 0)}/mes</div>
                        </div>
                        <div class="bg-surface-container-low p-4 rounded-xl text-center border border-outline-variant/20">
                            <div class="text-[10px] text-on-surface-variant uppercase tracking-wider font-medium mb-1">💰 Beneficio Total Estimado</div>
                            <div class="font-label-bold text-on-surface text-base">${formatCurrency(f.simulacion_excedentes?.beneficio_total_mes || f.escenario_1.ahorro_mensual)}/mes</div>
                            <div class="text-xs text-on-surface-variant mt-1">${formatCurrency(f.simulacion_excedentes?.beneficio_total_anual || f.escenario_1.ahorro_anual)}/año</div>
                        </div>
                        <div class="bg-surface-container-low p-4 rounded-xl text-center border border-primary/30 flex flex-col justify-center items-center">
                            <div class="text-[10px] text-primary uppercase tracking-wider font-bold mb-1">Ingreso Excedentes (25 Años)</div>
                            <div class="font-display-lg text-primary text-lg">${formatCurrency(f.resumen_25_anos?.valor_total_excedentes || 0)}</div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Cuerpo: Resumen + Escenarios -->
            <div class="p-6 lg:p-8 grid grid-cols-1 lg:grid-cols-2 gap-6">

                <!-- Resumen de Precios (izquierda) -->
                <div class="bg-surface-container-high p-6 rounded-xl order-2 lg:order-1">
                    <h3 class="font-headline-md text-on-surface mb-6">Resumen de Precios</h3>
                    <div class="space-y-4">
                        <div class="flex justify-between items-center pb-2 border-b border-outline-variant/10">
                            <span class="text-on-surface-variant">Subtotal Equipos y Servicios</span>
                            <span class="font-label-bold text-on-surface">${formatCurrency(f.subtotal)}</span>
                        </div>
                        <div class="flex justify-between items-center pb-2 border-b border-outline-variant/10">
                            <span class="text-on-surface-variant">+ Margen Comercial (${f.margen}%)</span>
                            <span class="font-label-bold text-primary">+${formatCurrency(f.montoMargen)}</span>
                        </div>
                        <div class="flex justify-between items-center pb-2 border-b border-outline-variant/10 text-sm">
                            <span class="text-on-surface font-medium">Subtotal con Margen</span>
                            <span class="font-label-bold text-on-surface text-base">${formatCurrency(f.subtotalConMargen)}</span>
                        </div>
                        <div class="flex justify-between items-center pb-2 border-b border-outline-variant/10">
                            <span class="text-on-surface-variant">+ IVA (${f.ivaPct}%)</span>
                            <span class="font-label-bold text-primary">+${formatCurrency(f.montoIva)}</span>
                        </div>
                        <div class="flex justify-between items-center pt-4">
                            <span class="font-label-bold text-on-surface text-headline-md">INVERSIÓN TOTAL</span>
                            <span class="font-display-lg text-primary text-3xl">${formatCurrency(f.totalConIva)}</span>
                        </div>
                    </div>
                </div>

                <!-- Escenarios (derecha, apilados) -->
                <div class="flex flex-col gap-4 order-1 lg:order-2">

                    <!-- Escenario 1 -->
                    <div class="bg-surface-container-high p-5 rounded-xl">
                        <div class="flex items-center justify-between mb-1">
                            <h4 class="text-on-surface-variant font-label-bold uppercase tracking-wider text-xs">Proyección Retorno por Ahorro</h4>
                            <span class="text-[11px] font-bold text-on-surface">ROI: ${f.escenario_1.roi_anos} años</span>
                        </div>
                        <div class="h-[150px] w-full relative">
                            <canvas id="proyeccion-chart-s1"></canvas>
                        </div>
                        <div class="grid grid-cols-3 gap-2 pt-2 border-t border-outline-variant/10 mt-1">
                            <div class="text-center">
                                <div class="text-[9px] text-on-surface-variant uppercase">Inversión</div>
                                <div class="font-label-bold text-on-surface text-xs">${formatCurrency(f.total_inversion)}</div>
                            </div>
                            <div class="text-center">
                                <div class="text-[9px] text-on-surface-variant uppercase">Ahorro / Mes</div>
                                <div class="font-label-bold text-success text-xs">+${formatCurrency(f.escenario_1.ahorro_mensual)}</div>
                            </div>
                            <div class="text-center">
                                <div class="text-[9px] text-on-surface-variant uppercase">Ahorro / Año</div>
                                <div class="font-label-bold text-success text-xs">+${formatCurrency(f.escenario_1.ahorro_anual)}</div>
                            </div>
                        </div>
                    </div>

                    ${c.incluir_ley1715 ? `
                    <!-- Escenario 2: Con Ley 1715 (condicional) -->
                    <div class="bg-surface-container-high p-5 rounded-xl relative overflow-hidden border border-primary/30 shadow-[0_0_20px_rgba(255,200,0,0.08)]">
                        <div class="absolute top-0 left-0 w-1 h-full bg-primary"></div>
                        <div class="flex items-center justify-between mb-1">
                            <h4 class="text-primary font-label-bold uppercase tracking-wider text-xs">${f.escenario_2.titulo}</h4>
                            <span class="flex items-center gap-1.5"><span class="text-[11px] font-bold text-primary">ROI: ${f.escenario_2.roi_anos} años</span> <span class="material-symbols-outlined text-primary text-[16px]">verified</span></span>
                        </div>
                        <div class="h-[150px] w-full relative">
                            <canvas id="proyeccion-chart-s2"></canvas>
                        </div>
                        <div class="grid grid-cols-3 gap-2 pt-2 border-t border-primary/10 mt-1">
                            <div class="text-center">
                                <div class="text-[9px] text-on-surface-variant uppercase">Inversión Neta</div>
                                <div class="font-label-bold text-on-surface text-xs">${formatCurrency(f.escenario_2.inversion_neta)}</div>
                            </div>
                            <div class="text-center">
                                <div class="text-[9px] text-on-surface-variant uppercase">Beneficio Fiscal</div>
                                <div class="font-label-bold text-primary text-xs">${formatCurrency(f.escenario_2.beneficio_fiscal)}</div>
                            </div>
                            <div class="text-center">
                                <div class="text-[9px] text-on-surface-variant uppercase">Deducción (${c.deduccion}%)</div>
                                <div class="font-label-bold text-primary text-xs">${formatCurrency(f.total_inversion * c.deduccion / 100)}</div>
                            </div>
                        </div>
                    </div>
                    ` : ``}

                </div>
            </div>

            <!-- Gráfico 25 Años -->
            <div class="px-6 lg:px-8 pb-6 lg:pb-8">
                <div class="bg-surface-container-low p-6 rounded-xl">
                    <h3 class="font-headline-md text-on-surface mb-6">Proyección de Flujo de Caja (25 Años)</h3>
                    <div class="h-[300px] w-full relative">
                        <canvas id="roi-chart"></canvas>
                    </div>
                    <div class="flex gap-6 mt-4 justify-center">
                        <div class="flex items-center gap-2 text-xs text-on-surface-variant">
                            <span class="w-6 h-0.5 bg-on-surface-variant"></span> Sin Incentivos
                        </div>
                        ${c.incluir_ley1715 ? `
                        <div class="flex items-center gap-2 text-xs text-on-surface-variant">
                            <span class="w-6 h-0.5 bg-primary"></span> Con Ley 1715
                        </div>
                        ` : ''}
                    </div>
                </div>
            </div>

            <!-- Footer -->
            <div class="p-6 lg:px-8 lg:pb-8 flex justify-between border-t border-outline-variant/30 pt-6">
                <button onclick="goToStep(2)" class="sq-btn sq-btn-ghost"><span class="material-symbols-outlined">arrow_back</span> Atrás</button>
                <button onclick="goToStep(4)" class="sq-btn sq-btn-primary">Generar Propuesta <span class="material-symbols-outlined">arrow_forward</span></button>
            </div>
        </div>
    `;

    setTimeout(() => {
        renderChart();
        renderProyeccionChart('proyeccion-chart-s1', 'ahorro_acumulado_s1');
        if (stateCotizador.config.incluir_ley1715) {
            renderProyeccionChart('proyeccion-chart-s2', 'ahorro_acumulado_s2');
        }
    }, 150);
}

async function updateConfig(key, val) {
    if (typeof val === 'boolean') {
        stateCotizador.config[key] = val;
    } else {
        stateCotizador.config[key] = parseFloat(val);
    }
    if (key !== 'mostrar_precios_pdf') {
        await calculateFinances();
    }
    renderStep();
}

function renderChart() {
    const ctx = document.getElementById('roi-chart');
    if (!ctx) return;

    if (chartInstance) chartInstance.destroy();

    const data = stateCotizador.financiero.proyeccion;
    const labels = data.map(d => `Año ${d.anio}`);
    const s1 = data.map(d => d.saldo_inversion_s1);
    const incluir1715 = stateCotizador.config.incluir_ley1715;

    Chart.defaults.color = '#9b9078';
    Chart.defaults.font.family = 'Inter';

    const datasets = [
        {
            label: 'Saldo Sin Incentivos',
            data: s1,
            borderColor: '#9b9078',
            borderWidth: 2,
            tension: 0.3,
            pointRadius: 0
        }
    ];

    if (incluir1715) {
        const s2 = data.map(d => d.saldo_inversion_s2);
        datasets.push({
            label: 'Saldo Con Ley 1715',
            data: s2,
            borderColor: '#ffc800',
            backgroundColor: 'rgba(255, 200, 0, 0.1)',
            borderWidth: 3,
            tension: 0.3,
            fill: true,
            pointRadius: 2,
            pointBackgroundColor: '#ffc800'
        });
    }

    chartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: datasets
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: '#1f2020',
                    titleColor: '#e4e2e1',
                    bodyColor: '#e4e2e1',
                    borderColor: '#4f4632',
                    borderWidth: 1,
                    callbacks: {
                        label: function(context) {
                            return context.dataset.label + ': ' + formatCurrency(context.parsed.y);
                        }
                    }
                }
            },
            scales: {
                y: {
                    grid: { color: 'rgba(79, 70, 50, 0.2)' },
                    ticks: {
                        callback: function(value) {
                            return '$' + (value / 1000000).toFixed(1) + 'M';
                        }
                    }
                },
                x: {
                    grid: { display: false },
                    ticks: { maxTicksLimit: 12 }
                }
            }
        }
    });
}

function renderProyeccionChart(canvasId, acumuladoField) {
    // Destroy existing chart instance for this canvas
    if (proyeccionCharts[canvasId]) {
        proyeccionCharts[canvasId].destroy();
    }

    const ctx = document.getElementById(canvasId);
    if (!ctx) return;

    const data = stateCotizador.financiero.proyeccion;
    if (!data || data.length === 0) return;

    const labels = data.map(d => d.anio);
    const valorAuto = data.map(d => d.valor_autoconsumo || d.valor_energia || 0);
    const valorExc = data.map(d => d.valor_excedentes || 0);
    const aom = data.map(d => -d.aom);
    const acumulado = data.map(d => d[acumuladoField] || 0);

    proyeccionCharts[canvasId] = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Ahorro Autoconsumo',
                    data: valorAuto,
                    backgroundColor: 'rgba(76, 175, 80, 0.6)',
                    borderColor: '#4caf50',
                    borderWidth: 1,
                    borderRadius: 2,
                    order: 2
                },
                {
                    label: 'Venta Excedentes (30%)',
                    data: valorExc,
                    backgroundColor: 'rgba(2, 132, 199, 0.6)',
                    borderColor: '#0284c7',
                    borderWidth: 1,
                    borderRadius: 2,
                    order: 2
                },
                {
                    label: 'Costo AOM',
                    data: aom,
                    backgroundColor: 'rgba(244, 67, 54, 0.4)',
                    borderColor: '#f44336',
                    borderWidth: 1,
                    borderRadius: 2,
                    order: 2
                },
                {
                    label: 'Retorno Acumulado',
                    data: acumulado,
                    type: 'line',
                    borderColor: '#ffc800',
                    backgroundColor: 'rgba(255, 200, 0, 0.08)',
                    borderWidth: 2,
                    pointRadius: 0,
                    tension: 0.3,
                    fill: true,
                    yAxisID: 'y1',
                    order: 1
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 0 },
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: '#1f2020',
                    titleColor: '#e4e2e1',
                    bodyColor: '#e4e2e1',
                    borderColor: '#4f4632',
                    borderWidth: 1,
                    callbacks: {
                        label: function(context) {
                            const val = context.parsed.y;
                            const label = context.dataset.label;
                            if (label === 'Costo AOM') {
                                return label + ': -' + formatCurrency(Math.abs(val));
                            }
                            return label + ': ' + formatCurrency(val);
                        }
                    }
                }
            },
            scales: {
                y: {
                    position: 'left',
                    grid: { color: 'rgba(79, 70, 50, 0.15)', drawBorder: false },
                    border: { display: false },
                    ticks: {
                        maxTicksLimit: 5,
                        callback: function(value) {
                            if (Math.abs(value) >= 1000000) {
                                return '$' + (value / 1000000).toFixed(1) + 'M';
                            }
                            return '$' + (value / 1000).toFixed(0) + 'K';
                        },
                        font: { size: 9 }
                    }
                },
                y1: {
                    position: 'right',
                    grid: { display: false },
                    border: { display: false },
                    ticks: {
                        maxTicksLimit: 4,
                        callback: function(value) {
                            if (Math.abs(value) >= 1000000) {
                                return '$' + (value / 1000000).toFixed(1) + 'M';
                            }
                            return '$' + (value / 1000).toFixed(0) + 'K';
                        },
                        font: { size: 9 }
                    }
                },
                x: {
                    grid: { display: false },
                    ticks: { maxTicksLimit: 8, font: { size: 8 } }
                }
            }
        }
    });
}

function formatCurrency(num) {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(num || 0);
}
function formatNumber(num) {
    return new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(num || 0);
}
function addDays(date, days) {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d.toISOString().split('T')[0];
}
function addBusinessDays(startDate, days) {
    let d = new Date(startDate);
    let added = 0;
    while (added < days) {
        d.setDate(d.getDate() + 1);
        if (d.getDay() !== 0 && d.getDay() !== 6) {
            added++;
        }
    }
    if (days === 0) {
        while (d.getDay() === 0 || d.getDay() === 6) {
            d.setDate(d.getDate() + 1);
        }
    }
    return d.toISOString().split('T')[0];
}

// ══════════════ STEP 4: RESUMEN Y GUARDAR ══════════════

function renderStep4(container) {
    const c = stateCotizador.clienteSelected;
    const d = stateCotizador.dimensionamiento;
    const f = stateCotizador.financiero;
    const esSuministro = stateCotizador.tipoPropuesta === 'suministro';

    // Convert old format (semana) to new format (fecha_inicio/fecha_fin)
    if (stateCotizador.cronograma.length > 0 && stateCotizador.cronograma[0].semana !== undefined) {
        const today = new Date();
        stateCotizador.cronograma = stateCotizador.cronograma.map(r => {
            const start = new Date(today);
            start.setDate(start.getDate() + (r.semana - 1) * 7);
            const end = new Date(start);
            end.setDate(end.getDate() + 3);
            return { fecha_inicio: start.toISOString().split('T')[0], fecha_fin: end.toISOString().split('T')[0], actividad: r.actividad, completado: r.completado || false };
        });
    }

    // Generate default cronograma if empty.
    // En propuestas de suministro (productos/servicios) NO se carga cronograma.
    if ((!stateCotizador.cronograma || stateCotizador.cronograma.length === 0) && !esSuministro) {
        // Start 15 business days from today
        const base_date = addBusinessDays(new Date(), 15);
        stateCotizador.cronograma = [
            {fecha_inicio: addBusinessDays(base_date, 0), fecha_fin: addBusinessDays(base_date, 2), actividad: 'Firma de contrato y anticipo', completado: false},
            {fecha_inicio: addBusinessDays(base_date, 3), fecha_fin: addBusinessDays(base_date, 4), actividad: 'Compra de equipos y materiales', completado: false},
            {fecha_inicio: addBusinessDays(base_date, 5), fecha_fin: addBusinessDays(base_date, 6), actividad: 'Diseño eléctrico y memorias de cálculo', completado: false},
            {fecha_inicio: addBusinessDays(base_date, 7), fecha_fin: addBusinessDays(base_date, 9), actividad: 'Instalación de estructura y paneles', completado: false},
            {fecha_inicio: addBusinessDays(base_date, 10), fecha_fin: addBusinessDays(base_date, 11), actividad: 'Instalación eléctrica e inversor', completado: false},
            {fecha_inicio: addBusinessDays(base_date, 12), fecha_fin: addBusinessDays(base_date, 12), actividad: 'Pruebas y puesta en marcha', completado: false},
            {fecha_inicio: addBusinessDays(base_date, 13), fecha_fin: addBusinessDays(base_date, 14), actividad: 'Entrega y último pago', completado: false}
        ];
    }

    container.innerHTML = `
        <div class="p-8 fade-in flex flex-col gap-8">
            <div class="flex flex-col md:flex-row gap-8">
                <div class="flex-1">
                    <div class="bg-surface-container-high p-6 rounded-xl border border-primary/20 relative overflow-hidden mb-6">
                        <div class="absolute -right-12 -top-12 opacity-10">
                            <span class="material-symbols-outlined text-[150px] text-primary">verified</span>
                        </div>
                        <h2 class="font-headline-md text-primary mb-1">¡Propuesta Lista!</h2>
                        <p class="text-on-surface-variant font-body-md mb-6">Revisa los datos y genera el documento final.</p>

                        <div class="grid grid-cols-2 gap-y-4 gap-x-2 text-sm">
                            <div class="text-on-surface-variant">Cliente:</div>
                            <div class="font-label-bold">${c.nombre}</div>
                            <div class="text-on-surface-variant">Tipo:</div>
                            <div class="font-label-bold">${esSuministro ? 'Productos y servicios' : 'Planta solar fotovoltaica'}</div>
                            <div class="text-on-surface-variant">Inversión:</div>
                            <div class="font-label-bold text-primary">${formatCurrency(f.total_inversion)}</div>
                            ${esSuministro ? '' : `<div class="text-on-surface-variant">Sistema:</div><div class="font-label-bold">${d.potencia_kwp} kWp</div><div class="text-on-surface-variant">Retorno (Ley 1715):</div><div class="font-label-bold">${f.escenario_2.roi_anos} Años</div><div class="text-on-surface-variant">Ahorro 25 Años:</div><div class="font-label-bold text-success">+${formatCurrency(f.resumen_25_anos.ahorro_neto_25)}</div>`}
                        </div>
                    </div>

                    <div class="mb-4">
                        <label class="sq-label">Notas Adicionales (Internas)</label>
                        <textarea id="cot-notas" class="sq-input" rows="3"></textarea>
                    </div>
                </div>

                <div class="w-full md:w-64 flex flex-col gap-4 justify-center">
                    <button onclick="guardarCotizacion('borrador')" class="sq-btn sq-btn-secondary sq-btn-lg justify-start">
                        <span class="material-symbols-outlined">save</span> Guardar Borrador
                    </button>
                    <button onclick="guardarCotizacion('enviada', true)" class="sq-btn sq-btn-secondary sq-btn-lg justify-start">
                        <span class="material-symbols-outlined">visibility</span> Guardar y Vista Previa
                    </button>
                    <button onclick="guardarYDescargarPDF()" class="sq-btn sq-btn-primary sq-btn-lg justify-start shadow-xl shadow-primary/20">
                        <span class="material-symbols-outlined">download</span> Guardar y Descargar PDF
                    </button>
                </div>
            </div>

            ${esSuministro ? `
            <!-- Cronograma para Suministro (con Checkbox para agregar o quitar) -->
            <div class="bg-surface-container-low p-6 rounded-xl border border-outline-variant/30">
                <div class="flex flex-col sm:flex-row justify-between sm:items-center gap-3 mb-4">
                    <div>
                        <div class="flex items-center gap-2">
                            <h3 class="font-headline-md text-on-surface">Cronograma de Trabajo</h3>
                            <span class="text-xs text-on-surface-variant font-label-bold uppercase bg-surface-container px-2 py-0.5 rounded">Opcional</span>
                        </div>
                        <p class="text-xs text-on-surface-variant mt-1">Activa esta casilla para planificar y mostrar las etapas de entrega, instalación o prestación del servicio en la propuesta.</p>
                    </div>
                    <label class="flex items-center gap-2.5 cursor-pointer text-sm font-label-bold text-primary bg-primary/10 hover:bg-primary/20 px-4 py-2.5 rounded-xl border border-primary/30 transition-all select-none">
                        <input type="checkbox" id="check-crono-suministro-step4" ${stateCotizador.cronograma && stateCotizador.cronograma.length > 0 ? 'checked' : ''} onchange="toggleCronogramaSuministro(this.checked)" class="w-5 h-5 accent-primary rounded cursor-pointer">
                        <span>Incluir Cronograma de Trabajo</span>
                    </label>
                </div>

                ${stateCotizador.cronograma && stateCotizador.cronograma.length > 0 ? `
                <div class="flex justify-end mb-3">
                    <button type="button" onclick="addCronogramaRow()" class="sq-btn sq-btn-secondary sq-btn-sm flex items-center gap-1">
                        <span class="material-symbols-outlined text-[16px]">add</span> Agregar Fila
                    </button>
                </div>
                <div class="overflow-x-auto">
                    <table class="w-full text-left">
                        <thead class="text-xs uppercase text-on-surface-variant bg-surface-container border-b border-outline-variant/20">
                            <tr>
                                <th class="px-2 py-3 w-8"></th>
                                <th class="px-4 py-3 w-32">Inicio</th>
                                <th class="px-4 py-3 w-32">Fin</th>
                                <th class="px-4 py-3">Actividad</th>
                                <th class="px-4 py-3 w-12"></th>
                            </tr>
                        </thead>
                        <tbody id="crono-rows" class="crono-drag-container">
                            ${stateCotizador.cronograma.map((r, i) => cronoRowHtml(r, i)).join('')}
                        </tbody>
                    </table>
                </div>
                ` : `
                <div class="p-6 text-center text-on-surface-variant text-sm bg-surface-container-high/40 rounded-lg border border-dashed border-outline-variant/30">
                    <span class="material-symbols-outlined text-[28px] text-on-surface-variant/60 mb-1 block">event_busy</span>
                    El cronograma de trabajo no se incluirá en esta propuesta de productos/servicios. Marca la casilla de arriba si deseas agregarlo.
                </div>
                `}
            </div>
            ` : `
            <!-- Cronograma editable (solo propuestas solares) -->
            <div class="bg-surface-container-low p-6 rounded-xl">
                <div class="flex items-center justify-between mb-4">
                    <h3 class="font-headline-md text-on-surface">Cronograma de Ejecución y Pagos</h3>
                    <button onclick="addCronogramaRow()" class="sq-btn sq-btn-secondary sq-btn-sm">
                        <span class="material-symbols-outlined text-[16px]">add</span> Agregar Fila
                    </button>
                </div>
                <div class="overflow-x-auto">
                    <table class="w-full text-left">
                        <thead class="text-xs uppercase text-on-surface-variant bg-surface-container border-b border-outline-variant/20">
                            <tr>
                                <th class="px-2 py-3 w-8"></th>
                                <th class="px-4 py-3 w-28">Inicio</th>
                                <th class="px-4 py-3 w-28">Fin</th>
                                <th class="px-4 py-3">Actividad</th>
                                <th class="px-4 py-3 w-12"></th>
                            </tr>
                        </thead>
                        <tbody id="crono-rows" class="crono-drag-container">
                            ${stateCotizador.cronograma.map((r, i) => cronoRowHtml(r, i)).join('')}
                        </tbody>
                    </table>
                </div>
            </div>`}
        </div>
        <div class="px-8 pb-8 flex border-t border-outline-variant/30 pt-6 mt-4">
            <button onclick="goToStep(3)" class="sq-btn sq-btn-ghost">Atrás</button>
        </div>
    `;

    setupCronoDragDrop();
}

function cronoRowHtml(row, idx) {
    return `
        <tr draggable="true" data-index="${idx}" class="border-b border-outline-variant/10 hover:bg-surface-container/50 transition-colors crono-drag-row">
            <td class="px-2 py-2 text-center cursor-grab text-on-surface-variant crono-drag-handle">
                <span class="material-symbols-outlined text-[18px]">drag_indicator</span>
            </td>
            <td class="px-4 py-2">
                <input type="date" class="sq-input w-full text-sm" value="${row.fecha_inicio || ''}" onchange="updateCrono(${idx},'fecha_inicio',this.value)">
            </td>
            <td class="px-4 py-2">
                <input type="date" class="sq-input w-full text-sm" value="${row.fecha_fin || ''}" onchange="updateCrono(${idx},'fecha_fin',this.value)">
            </td>
            <td class="px-4 py-2">
                <input type="text" class="sq-input w-full text-sm" value="${row.actividad.replace(/"/g,'&quot;')}" onchange="updateCrono(${idx},'actividad',this.value)">
            </td>
            <td class="px-4 py-2 text-center">
                <button onclick="removeCronoRow(${idx})" class="text-on-surface-variant hover:text-error transition-colors p-1">
                    <span class="material-symbols-outlined text-[18px]">close</span>
                </button>
            </td>
        </tr>
    `;
}

function updateCrono(idx, field, val) {
    stateCotizador.cronograma[idx][field] = val;
}

function removeCronoRow(idx) {
    stateCotizador.cronograma.splice(idx, 1);
    renderStep();
}

function setupCronoDragDrop() {
    const tbody = document.getElementById('crono-rows');
    if (!tbody) return;

    // Remove old listeners by cloning (to avoid duplicates on re-render)
    const newTbody = tbody.cloneNode(true);
    tbody.parentNode.replaceChild(newTbody, tbody);

    newTbody.addEventListener('dragstart', e => {
        const tr = e.target.closest('.crono-drag-row');
        if (!tr) return;
        tr.classList.add('opacity-40');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', tr.dataset.index);
    });

    newTbody.addEventListener('dragend', e => {
        const tr = e.target.closest('.crono-drag-row');
        if (tr) tr.classList.remove('opacity-40');
        newTbody.querySelectorAll('.crono-drag-row').forEach(r => r.classList.remove('border-t-2', 'border-primary'));
    });

    newTbody.addEventListener('dragover', e => {
        e.preventDefault();
        const tr = e.target.closest('.crono-drag-row');
        if (!tr) return;
        newTbody.querySelectorAll('.crono-drag-row').forEach(r => r.classList.remove('border-t-2', 'border-primary'));
        const rect = tr.getBoundingClientRect();
        if (e.clientY < rect.top + rect.height / 2) {
            tr.classList.add('border-t-2', 'border-primary');
        } else {
            // Add a visual indicator on the bottom by targeting the next sibling
            const next = tr.nextElementSibling;
            if (next && next.classList.contains('crono-drag-row')) {
                next.classList.add('border-t-2', 'border-primary');
            }
        }
    });

    newTbody.addEventListener('drop', e => {
        e.preventDefault();
        newTbody.querySelectorAll('.crono-drag-row').forEach(r => r.classList.remove('border-t-2', 'border-primary'));
        const fromIdx = parseInt(e.dataTransfer.getData('text/plain'));
        const tr = e.target.closest('.crono-drag-row');
        if (!tr || isNaN(fromIdx)) return;
        let toIdx = parseInt(tr.dataset.index);
        if (fromIdx === toIdx) return;

        const rect = tr.getBoundingClientRect();
        const insertAfter = e.clientY > rect.top + rect.height / 2;
        let insertAt;
        if (fromIdx < toIdx) {
            insertAt = insertAfter ? toIdx : toIdx - 1;
        } else {
            insertAt = insertAfter ? toIdx + 1 : toIdx;
        }

        const item = stateCotizador.cronograma.splice(fromIdx, 1)[0];
        stateCotizador.cronograma.splice(insertAt, 0, item);
        renderStep();
    });
}

function addCronogramaRow() {
    const last = stateCotizador.cronograma[stateCotizador.cronograma.length - 1];
    const lastEnd = last ? last.fecha_fin : new Date().toISOString().split('T')[0];
    stateCotizador.cronograma.push({fecha_inicio: lastEnd, fecha_fin: lastEnd, actividad: '', completado: false});
    renderStep();
}

async function guardarCotizacion(estado, openPdf = false) {
    recalcularPotenciaPico();
    const c = stateCotizador.clienteSelected;
    const d = stateCotizador.dimensionamiento;
    const f = stateCotizador.financiero;
    const notas = document.getElementById('cot-notas').value;

    const payload = {
        cliente_id: c.id,
        // La empresa de la propuesta es la del cliente (el backend la honra solo si es superadmin)
        empresa_id: c.empresa_id || undefined,
        estado: estado,
        panel_id: (stateCotizador.items.find(i => i.categoria === 'panel' || i.categoria === 'Paneles Solares') || d.panel || {}).equipo_id || (d.panel ? d.panel.id : null),
        inversor_id: (stateCotizador.items.find(i => i.categoria === 'inversor' || i.categoria === 'Inversores' || i.categoria === 'Inversor') || d.inversor_sugerido || {}).equipo_id || (d.inversor_sugerido ? d.inversor_sugerido.id : null),
        bateria_id: (stateCotizador.items.find(i => i.categoria === 'bateria' || i.categoria === 'Baterías') || {}).equipo_id || null,
        num_baterias: (stateCotizador.items.find(i => i.categoria === 'bateria') || {}).cantidad || 0,
        potencia_kwp: d.potencia_kwp,
        num_paneles: d.num_paneles,
        produccion_diaria_kwh: d.produccion_diaria_kwh,
        produccion_mensual_kwh: d.produccion_mensual_kwh,
        area_requerida_m2: d.area_requerida_m2,
        peso_total_kg: d.peso_total_kg,
        items_json: JSON.stringify({
            tipo_propuesta: stateCotizador.tipoPropuesta,
            mostrar_precios: stateCotizador.config.mostrar_precios_pdf !== false,
            incluir_ley1715: stateCotizador.config.incluir_ley1715,
            base_consumo: stateCotizador.baseConsumo || 'promedio',
            items: stateCotizador.items
        }),
        subtotal: f.subtotal,
        margen_comercial_pct: f.margen,
        total_inversion: f.total_inversion,
        ahorro_mensual: f.escenario_1.ahorro_mensual,
        ahorro_anual: f.escenario_1.ahorro_anual,
        roi_sin_incentivos_meses: f.escenario_1.roi_meses,
        roi_con_incentivos_meses: f.escenario_2.roi_meses,
        deduccion_renta_pct: stateCotizador.config.deduccion,
        degradacion_anual_pct: stateCotizador.config.degradacion,
        inflacion_tarifa_pct: stateCotizador.config.inflacion,
        aom_anual: f.proyeccion && f.proyeccion[0] ? f.proyeccion[0].aom : 0,
        aom_incremento_pct: stateCotizador.config.aom_inc,
        pct_autoconsumo: stateCotizador.config.auto,
        precio_excedente_kwh: stateCotizador.config.exc,
        proyeccion_25_json: JSON.stringify(f.proyeccion),
        cronograma_json: JSON.stringify(stateCotizador.cronograma || []),
        notas: notas
    };

    try {
        let res;
        const editId = App.editingCotizacionId;
        if (editId) {
            res = await API.put(`/cotizaciones/${editId}`, { ...payload, estado });
            showToast('Propuesta actualizada', 'success');
            App.editingCotizacionId = null;
            App.editingCotizacionInfo = null;
        } else {
            res = await API.post('/cotizaciones', payload);
            showToast(res.message, 'success');
        }

        // Reset state
        stateCotizador = { step: 1, tipoPropuesta: 'solar', clientes: [], clienteSelected: null, baseConsumo: 'promedio', paneles: stateCotizador.paneles, inversores: stateCotizador.inversores, baterias: stateCotizador.baterias, materiales: stateCotizador.materiales, productos: stateCotizador.productos, servicios: stateCotizador.servicios, dimensionamiento: null, financiero: null, items: [], removedAutoItems: [], cronograma: [], config: stateCotizador.config };

        const targetId = editId || res.id;
        App.guardandoPdfId = targetId;
        if (openPdf) {
            const win = window.open(`/pdf/${targetId}`, '_blank');
            if (!win) {
                // El navegador bloqueó la pestaña emergente (p. ej. Opera): se abre
                // la vista del PDF en esta misma pestaña, donde no puede bloquearse.
                window.location.href = `/pdf/${targetId}`;
                return;
            }
        }
        navigateTo('propuestas');
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function guardarYDescargarPDF() {
    App.guardandoPdfId = null;
    await guardarCotizacion('enviada');
    const id = App.guardandoPdfId;
    if (!id) {
        alert('No se pudo guardar la cotización para generar el PDF. Revisa los datos del paso 2 y vuelve a intentarlo.');
        return;
    }
    App.guardandoPdfId = null;
    setTimeout(() => {
        const win = window.open(`/pdf/${id}?download=1`, '_blank');
        if (!win) {
            // Navegadores como Opera bloquean la pestaña emergente cuando se abre
            // fuera del gesto del usuario. En esta misma pestaña la descarga
            // automática no puede bloquearse (y queda el botón Descargar PDF).
            window.location.href = `/pdf/${id}?download=1`;
        }
    }, 500);
}

let draggedItemId = null;
function dragItem(e, id) {
    draggedItemId = id;
    e.dataTransfer.effectAllowed = "move";
    e.target.style.opacity = '0.5';
}
function allowDrop(e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
}
function dropItem(e, targetId) {
    e.preventDefault();
    if (draggedItemId === targetId) return;

    const items = stateCotizador.items;
    const fromIdx = items.findIndex(i => i.id === draggedItemId);
    const toIdx = items.findIndex(i => i.id === targetId);

    if (fromIdx !== -1 && toIdx !== -1) {
        const item = items.splice(fromIdx, 1)[0];
        items.splice(toIdx, 0, item);
        renderBOMTable();
    }
}
function dragEnd(e) {
    e.target.style.opacity = '1';
}
