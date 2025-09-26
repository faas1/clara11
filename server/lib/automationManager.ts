import fs from 'fs';
import path from 'path';
import { detectNewClients, processNewClients } from './clientMonitor.js';

// Configurações da automação via environment variables
export const AUTOMATION_CONFIG = {
  DETECTION_INTERVAL_MINUTES: parseInt(process.env.CLIENT_DETECTION_INTERVAL_MINUTES || '2'),
  PROCESSING_ENABLED: process.env.AUTOMATION_PROCESSING_ENABLED !== 'false',
  PERSIST_STATE: process.env.AUTOMATION_PERSIST_STATE !== 'false',
  MAX_RETRIES: parseInt(process.env.AUTOMATION_MAX_RETRIES || '3'),
  RETRY_DELAY_SECONDS: parseInt(process.env.AUTOMATION_RETRY_DELAY_SECONDS || '30'),
};

// Arquivo para persistir o estado da automação
const AUTOMATION_STATE_FILE = path.join(process.cwd(), 'data', 'automation_state.json');

// Interface para o estado da automação
interface AutomationState {
  isRunning: boolean;
  startedAt: string;
  lastExecutions: Record<string, {
    clientId: string;
    tenantId: string;
    lastRun: string;
    lastSuccess: string | null;
    lastError: string | null;
    consecutiveErrors: number;
    totalExecutions: number;
    totalNewClientsDetected: number;
    totalEventsCreated: number;
    status: 'running' | 'paused' | 'error' | 'stopped';
  }>;
  globalStats: {
    totalExecutions: number;
    totalNewClientsDetected: number;
    totalEventsCreated: number;
    totalErrors: number;
    uptime: number;
  };
  settings: {
    detectionIntervalMinutes: number;
    processingEnabled: boolean;
    maxRetries: number;
  };
}

// Interface para chaves de idempotência de eventos
interface EventIdempotencyCache {
  [key: string]: {
    clientKey: string; // telefone ou email do cliente
    eventId: string; // ID do evento no Google Calendar
    createdAt: string;
    eventDate: string;
    eventTitle: string;
  };
}

// Estado em memória da automação
let automationState: AutomationState = {
  isRunning: false,
  startedAt: '',
  lastExecutions: {},
  globalStats: {
    totalExecutions: 0,
    totalNewClientsDetected: 0,
    totalEventsCreated: 0,
    totalErrors: 0,
    uptime: 0,
  },
  settings: {
    detectionIntervalMinutes: AUTOMATION_CONFIG.DETECTION_INTERVAL_MINUTES,
    processingEnabled: AUTOMATION_CONFIG.PROCESSING_ENABLED,
    maxRetries: AUTOMATION_CONFIG.MAX_RETRIES,
  }
};

// Cache de idempotência para eventos
let eventIdempotencyCache: EventIdempotencyCache = {};

// Map para controlar timers ativos por tenant
const activeTimers = new Map<string, NodeJS.Timeout>();

// Função para garantir que o diretório data existe
function ensureDataDirectory() {
  const dataDir = path.dirname(AUTOMATION_STATE_FILE);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

// Função para carregar estado da automação do arquivo
function loadAutomationStateFromFile() {
  try {
    ensureDataDirectory();
    
    // Carregar estado principal da automação
    if (fs.existsSync(AUTOMATION_STATE_FILE)) {
      const data = fs.readFileSync(AUTOMATION_STATE_FILE, 'utf8');
      const savedState = JSON.parse(data);
      
      // Mesclar com estado atual, preservando configurações dinâmicas
      automationState = {
        ...savedState,
        isRunning: false, // Sempre inicia parado após reinicialização
        settings: {
          ...savedState.settings,
          detectionIntervalMinutes: AUTOMATION_CONFIG.DETECTION_INTERVAL_MINUTES,
          processingEnabled: AUTOMATION_CONFIG.PROCESSING_ENABLED,
          maxRetries: AUTOMATION_CONFIG.MAX_RETRIES,
        }
      };
      
      console.log('📄 Estado da automação carregado do arquivo com sucesso');
    }
    
    // Carregar cache de idempotência de eventos
    const idempotencyCacheFile = path.join(process.cwd(), 'data', 'event_idempotency.json');
    if (fs.existsSync(idempotencyCacheFile)) {
      const cacheData = fs.readFileSync(idempotencyCacheFile, 'utf8');
      eventIdempotencyCache = JSON.parse(cacheData);
      
      // Limpar eventos antigos (mais de 30 dias)
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      
      let cleanedCount = 0;
      for (const [key, event] of Object.entries(eventIdempotencyCache)) {
        if (new Date(event.createdAt) < thirtyDaysAgo) {
          delete eventIdempotencyCache[key];
          cleanedCount++;
        }
      }
      
      if (cleanedCount > 0) {
        console.log(`🧹 Limpeza do cache de idempotência: ${cleanedCount} eventos antigos removidos`);
        saveEventIdempotencyCache();
      }
      
      console.log(`📄 Cache de idempotência carregado: ${Object.keys(eventIdempotencyCache).length} eventos`);
    }
    
  } catch (error) {
    console.error('❌ Erro ao carregar estado da automação do arquivo:', error);
  }
}

// Função para salvar estado da automação no arquivo
export function saveAutomationStateToFile(): boolean {
  if (!AUTOMATION_CONFIG.PERSIST_STATE) {
    return true; // Persistência desabilitada
  }
  
  try {
    ensureDataDirectory();
    
    // Calcular uptime
    if (automationState.startedAt) {
      const startTime = new Date(automationState.startedAt);
      const currentTime = new Date();
      automationState.globalStats.uptime = Math.floor((currentTime.getTime() - startTime.getTime()) / 1000);
    }
    
    fs.writeFileSync(AUTOMATION_STATE_FILE, JSON.stringify(automationState, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.error('❌ Erro ao salvar estado da automação no arquivo:', error);
    return false;
  }
}

// Função para salvar cache de idempotência
function saveEventIdempotencyCache(): boolean {
  if (!AUTOMATION_CONFIG.PERSIST_STATE) {
    return true;
  }
  
  try {
    ensureDataDirectory();
    const idempotencyCacheFile = path.join(process.cwd(), 'data', 'event_idempotency.json');
    fs.writeFileSync(idempotencyCacheFile, JSON.stringify(eventIdempotencyCache, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.error('❌ Erro ao salvar cache de idempotência:', error);
    return false;
  }
}

// Função para gerar chave de idempotência determinística
export function generateEventIdempotencyKey(clientKey: string, eventDate: string, eventTitle: string): string {
  // Normalizar dados para gerar chave consistente
  const normalizedClientKey = clientKey.toLowerCase().trim();
  const normalizedDate = eventDate.split('T')[0]; // Apenas a data, sem horário
  const normalizedTitle = eventTitle.toLowerCase().trim();
  
  return `${normalizedClientKey}-${normalizedDate}-${normalizedTitle}`;
}

// Função para verificar se evento já foi criado (idempotência)
export function isEventAlreadyCreated(clientKey: string, eventDate: string, eventTitle: string): boolean {
  const key = generateEventIdempotencyKey(clientKey, eventDate, eventTitle);
  return eventIdempotencyCache.hasOwnProperty(key);
}

// Função para marcar evento como criado
export function markEventAsCreated(clientKey: string, eventId: string, eventDate: string, eventTitle: string): void {
  const key = generateEventIdempotencyKey(clientKey, eventDate, eventTitle);
  eventIdempotencyCache[key] = {
    clientKey,
    eventId,
    createdAt: new Date().toISOString(),
    eventDate,
    eventTitle
  };
  
  saveEventIdempotencyCache();
  console.log(`✅ Evento marcado como criado no cache de idempotência: ${key}`);
}

// Função para executar verificação automática para um cliente específico
async function executeClientAutomation(clientId: string, tenantId: string): Promise<void> {
  const executionKey = `${clientId}-${tenantId}`;
  const now = new Date().toISOString();
  
  // Inicializar dados de execução se não existir
  if (!automationState.lastExecutions[executionKey]) {
    automationState.lastExecutions[executionKey] = {
      clientId,
      tenantId,
      lastRun: '',
      lastSuccess: null,
      lastError: null,
      consecutiveErrors: 0,
      totalExecutions: 0,
      totalNewClientsDetected: 0,
      totalEventsCreated: 0,
      status: 'running'
    };
  }
  
  const execution = automationState.lastExecutions[executionKey];
  execution.lastRun = now;
  execution.totalExecutions++;
  execution.status = 'running';
  
  automationState.globalStats.totalExecutions++;
  
  console.log(`🔍 Verificando novos clientes para cliente ${clientId} (tenant: ${tenantId})`);
  
  try {
    // Detectar novos clientes
    const detectionResult = await detectNewClients(clientId, tenantId);
    
    if (detectionResult.source === 'rate_limited') {
      console.log(`⏰ Rate limit ativo para ${clientId}/${tenantId} - pulando execução`);
      return;
    }
    
    if (detectionResult.source === 'supabase_error') {
      throw new Error('Erro ao acessar Supabase para detecção de clientes');
    }
    
    console.log(`🔍 Verificação de novos clientes concluída:`, {
      novos: detectionResult.newClients.length,
      fonte: detectionResult.source,
      processamento: { sucessos: 0, erros: 0 }
    });
    
    // Se há novos clientes e processamento está habilitado
    if (detectionResult.newClients.length > 0 && AUTOMATION_CONFIG.PROCESSING_ENABLED) {
      console.log(`🚀 Processando ${detectionResult.newClients.length} novos clientes automaticamente...`);
      
      const processingResults = await processNewClientsWithIdempotency(clientId, detectionResult.newClients);
      
      let sucessos = 0;
      let erros = 0;
      
      for (const result of processingResults) {
        if (result.success) {
          sucessos++;
          execution.totalEventsCreated++;
          automationState.globalStats.totalEventsCreated++;
        } else {
          erros++;
        }
      }
      
      console.log(`📊 Processamento concluído: ${sucessos} sucessos, ${erros} erros`);
    }
    
    // Atualizar estatísticas de sucesso
    execution.lastSuccess = now;
    execution.consecutiveErrors = 0;
    execution.totalNewClientsDetected += detectionResult.newClients.length;
    execution.status = 'running';
    
    automationState.globalStats.totalNewClientsDetected += detectionResult.newClients.length;
    
  } catch (error) {
    console.error(`❌ Erro na automação para ${clientId}/${tenantId}:`, error);
    
    // Atualizar estatísticas de erro
    execution.lastError = error.message;
    execution.consecutiveErrors++;
    execution.status = execution.consecutiveErrors >= AUTOMATION_CONFIG.MAX_RETRIES ? 'error' : 'running';
    
    automationState.globalStats.totalErrors++;
    
    // Se muitos erros consecutivos, pausar temporariamente este cliente
    if (execution.consecutiveErrors >= AUTOMATION_CONFIG.MAX_RETRIES) {
      console.error(`⏸️ Cliente ${clientId}/${tenantId} pausado após ${execution.consecutiveErrors} erros consecutivos`);
      execution.status = 'error';
    }
  }
  
  // Salvar estado atualizado
  saveAutomationStateToFile();
}

// Função para processar novos clientes com verificação de idempotência
async function processNewClientsWithIdempotency(clientId: string, newClients: any[]): Promise<any[]> {
  const results = [];
  
  for (const client of newClients) {
    try {
      // Dados padrão para reunião automática
      const eventDate = getNextBusinessDay();
      const eventTitle = `Reunião inicial - ${client.nome_completo}`;
      const clientKey = client.email_principal || client.telefone;
      
      // Verificar se evento já foi criado (idempotência)
      if (isEventAlreadyCreated(clientKey, eventDate, eventTitle)) {
        console.log(`⚠️ Evento já existe para ${client.nome_completo} em ${eventDate} - pulando criação`);
        results.push({
          client,
          success: true,
          skipped: true,
          reason: 'Evento já existe (idempotência)'
        });
        continue;
      }
      
      // Processar normalmente usando a função existente
      const processingResult = await processNewClients(clientId, [client]);
      
      // Se sucesso, marcar no cache de idempotência
      if (processingResult.length > 0 && processingResult[0].success && processingResult[0].calendarEvent) {
        markEventAsCreated(clientKey, processingResult[0].calendarEvent.id, eventDate, eventTitle);
      }
      
      results.push(processingResult[0] || {
        client,
        success: false,
        error: 'Falha no processamento'
      });
      
    } catch (error) {
      console.error(`❌ Erro ao processar cliente ${client.nome_completo}:`, error);
      results.push({
        client,
        success: false,
        error: error.message
      });
    }
  }
  
  return results;
}

// Função para obter próximo dia útil
function getNextBusinessDay(): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  
  // Se for sábado (6) ou domingo (0), pular para segunda-feira
  while (tomorrow.getDay() === 0 || tomorrow.getDay() === 6) {
    tomorrow.setDate(tomorrow.getDate() + 1);
  }
  
  return tomorrow.toISOString();
}

// Função para iniciar automação para um cliente específico
function startClientAutomation(clientId: string, tenantId: string): void {
  const timerKey = `${clientId}-${tenantId}`;
  
  // Se já existe timer para este cliente, limpar primeiro
  if (activeTimers.has(timerKey)) {
    clearInterval(activeTimers.get(timerKey)!);
    activeTimers.delete(timerKey);
  }
  
  // Executar imediatamente uma vez
  executeClientAutomation(clientId, tenantId).catch(error => {
    console.error(`❌ Erro na execução inicial para ${clientId}/${tenantId}:`, error);
  });
  
  // Configurar timer para execuções futuras
  const intervalMs = AUTOMATION_CONFIG.DETECTION_INTERVAL_MINUTES * 60 * 1000;
  const timer = setInterval(() => {
    executeClientAutomation(clientId, tenantId).catch(error => {
      console.error(`❌ Erro na execução automática para ${clientId}/${tenantId}:`, error);
    });
  }, intervalMs);
  
  activeTimers.set(timerKey, timer);
  
  console.log(`⏰ Automação iniciada para ${clientId}/${tenantId} - verificação a cada ${AUTOMATION_CONFIG.DETECTION_INTERVAL_MINUTES} minutos`);
}

// Função para parar automação de um cliente específico
function stopClientAutomation(clientId: string, tenantId: string): void {
  const timerKey = `${clientId}-${tenantId}`;
  
  if (activeTimers.has(timerKey)) {
    clearInterval(activeTimers.get(timerKey)!);
    activeTimers.delete(timerKey);
    
    // Atualizar status no estado
    const executionKey = `${clientId}-${tenantId}`;
    if (automationState.lastExecutions[executionKey]) {
      automationState.lastExecutions[executionKey].status = 'stopped';
    }
    
    console.log(`⏹️ Automação parada para ${clientId}/${tenantId}`);
  }
}

// Função principal para iniciar toda a automação
export function startAutomation(): void {
  if (automationState.isRunning) {
    console.log('⚠️ Automação já está rodando');
    return;
  }
  
  automationState.isRunning = true;
  automationState.startedAt = new Date().toISOString();
  
  // Client tenant mapping - mesmo do dashboard.ts
  const clientTenantMapping = {
    '1': 'tenant_a',
    '2': 'tenant_b',
    '3': 'tenant_c'
  };
  
  // Iniciar automação para cada cliente/tenant configurado
  for (const [clientId, tenantId] of Object.entries(clientTenantMapping)) {
    startClientAutomation(clientId, tenantId);
  }
  
  console.log(`🚀 Automação de detecção de novos clientes iniciada para ${Object.keys(clientTenantMapping).length} clientes`);
  console.log(`⚙️ Configuração: verificação a cada ${AUTOMATION_CONFIG.DETECTION_INTERVAL_MINUTES} minutos, processamento ${AUTOMATION_CONFIG.PROCESSING_ENABLED ? 'HABILITADO' : 'DESABILITADO'}`);
  
  saveAutomationStateToFile();
}

// Função para parar toda a automação
export function stopAutomation(): void {
  if (!automationState.isRunning) {
    console.log('⚠️ Automação já está parada');
    return;
  }
  
  // Parar todos os timers ativos
  for (const [timerKey, timer] of activeTimers.entries()) {
    clearInterval(timer);
    console.log(`⏹️ Timer parado: ${timerKey}`);
  }
  
  activeTimers.clear();
  
  // Atualizar status de todas as execuções
  for (const executionKey of Object.keys(automationState.lastExecutions)) {
    automationState.lastExecutions[executionKey].status = 'stopped';
  }
  
  automationState.isRunning = false;
  
  console.log('🛑 Automação de detecção de novos clientes parada');
  saveAutomationStateToFile();
}

// Função para obter estado atual da automação
export function getAutomationStatus(): AutomationState {
  // Atualizar uptime em tempo real
  if (automationState.startedAt && automationState.isRunning) {
    const startTime = new Date(automationState.startedAt);
    const currentTime = new Date();
    automationState.globalStats.uptime = Math.floor((currentTime.getTime() - startTime.getTime()) / 1000);
  }
  
  return { ...automationState };
}

// Função para obter estatísticas do cache de idempotência
export function getIdempotencyStats(): { totalEvents: number; recentEvents: number; oldestEvent: string | null; newestEvent: string | null } {
  const events = Object.values(eventIdempotencyCache);
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  
  const recentEvents = events.filter(event => new Date(event.createdAt) > sevenDaysAgo);
  
  let oldestEvent = null;
  let newestEvent = null;
  
  if (events.length > 0) {
    const dates = events.map(e => new Date(e.createdAt));
    oldestEvent = new Date(Math.min(...dates.map(d => d.getTime()))).toISOString();
    newestEvent = new Date(Math.max(...dates.map(d => d.getTime()))).toISOString();
  }
  
  return {
    totalEvents: events.length,
    recentEvents: recentEvents.length,
    oldestEvent,
    newestEvent
  };
}

// Carregar estado na inicialização do módulo
loadAutomationStateFromFile();

// Auto-salvar estado a cada 5 minutos para preservar dados em caso de falha
setInterval(() => {
  if (automationState.isRunning) {
    saveAutomationStateToFile();
  }
}, 5 * 60 * 1000);

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('📄 Recebido SIGTERM - salvando estado da automação...');
  stopAutomation();
  saveAutomationStateToFile();
});

process.on('SIGINT', () => {
  console.log('📄 Recebido SIGINT - salvando estado da automação...');
  stopAutomation();
  saveAutomationStateToFile();
});