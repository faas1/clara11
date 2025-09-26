import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import {
  BarChart3,
  TrendingUp,
  MessageCircle,
  DollarSign,
  Clock,
  ArrowUpRight,
  Users,
  Calendar,
  Settings,
  Shield,
  RefreshCw,
  Wifi,
  WifiOff,
  AlertTriangle,
  CheckCircle,
  Play,
  Pause,
  Activity,
  Zap,
  TrendingDown
} from 'lucide-react';

const Dashboard = () => {
  const { user, client, credentials } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  
  // Estados para gerenciamento das conexões e dados
  const [dashboardData, setDashboardData] = useState(null as any);
  const [dataSource, setDataSource] = useState('mock');
  const queryClientInstance = useQueryClient();

  // Use useQuery para buscar conexões com auto-update
  const { data: connectionsResponse, isLoading: isUpdating, refetch: refetchConnections } = useQuery({
    queryKey: ['/api/test-connections'],
    staleTime: 30000, // Considera dados válidos por 30 segundos
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });

  // Query para buscar dados do dashboard
  const { data: dashboardResponse, isLoading: isDashboardLoading, refetch: refetchDashboard } = useQuery({
    queryKey: ['/api/dashboard-data'],
    staleTime: 30000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });

  // Query para buscar eventos do calendário
  const { data: calendarResponse, isLoading: isCalendarLoading, refetch: refetchCalendar } = useQuery({
    queryKey: ['/api/calendar-events'],
    staleTime: 30000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });

  // Estado derivado das conexões com useMemo para evitar temporal dead zone
  const connectionStatus = React.useMemo(() => {
    if (connectionsResponse?.success && connectionsResponse?.connections) {
      return {
        supabase: connectionsResponse.connections.supabase || { status: 'unknown', message: '', hasCredentials: false },
        google_calendar: connectionsResponse.connections.google_calendar || { status: 'unknown', message: '', hasCredentials: false },
        whatsapp: connectionsResponse.connections.whatsapp || { status: 'unknown', message: '', hasCredentials: false },
        overall_status: connectionsResponse.connections.overall_status || 'unknown',
        last_updated: connectionsResponse.connections.timestamp || null
      };
    }
    
    // Valores padrão seguros quando não há dados
    return {
      supabase: { status: 'unknown', message: '', hasCredentials: false },
      google_calendar: { status: 'unknown', message: '', hasCredentials: false },
      whatsapp: { status: 'unknown', message: '', hasCredentials: false },
      overall_status: 'unknown',
      last_updated: null as string | null
    };
  }, [connectionsResponse]);

  // Query para status da automação (novo sistema independente)
  const { data: automationStatusResponse, isLoading: isLoadingAutomationStatus, refetch: refetchAutomationStatus } = useQuery({
    queryKey: ['/api/automation/status'],
    staleTime: 30000, // Dados válidos por 30 segundos
    refetchInterval: 60000, // Verificar status a cada 60 segundos
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    refetchIntervalInBackground: true, // Manter funcionando em background
  });

  // Query para detecção automática de novos clientes com polling (REMOVIDA - agora é automática no backend)
  const { data: newClientsResponse, isLoading: isCheckingNewClients, refetch: refetchNewClients } = useQuery({
    queryKey: ['/api/check-new-clients'],
    staleTime: 0, // Sempre buscar dados frescos
    refetchInterval: 60000, // Verificar a cada 60 segundos
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    refetchIntervalInBackground: false, // Pausar quando aba não está ativa
    enabled: false, // DESABILITADO: agora a automação roda no backend automaticamente
  });

  // Processar dados do dashboard quando a resposta muda
  useEffect(() => {
    if (dashboardResponse?.success && dashboardResponse?.data) {
      setDashboardData(dashboardResponse.data);
      setDataSource(dashboardResponse.source || 'supabase');
      console.log(`Dashboard data carregados: ${dashboardResponse.source || 'supabase'}, registros: ${dashboardResponse.data.length}`);
      
      toast({
        title: "Dados do dashboard atualizados!",
        description: `${dashboardResponse.data.length} registros carregados do ${dashboardResponse.source || 'supabase'}`,
        duration: 5000,
      });
    } else if (dashboardResponse?.success && dashboardResponse?.data?.length === 0) {
      // Dados válidos mas array vazio
      setDashboardData([]);
      setDataSource(dashboardResponse.source || 'supabase');
      console.log('Dashboard conectado mas sem dados');
    }
  }, [dashboardResponse, toast]);

  // Processar status das conexões
  useEffect(() => {
    if (connectionsResponse?.success) {
      console.log('Status das conexões atualizado:', connectionsResponse);
    }
  }, [connectionsResponse]);

  // Processar detecção de novos clientes
  useEffect(() => {
    if (newClientsResponse?.success && newClientsResponse?.detection) {
      const { newClientsCount, newClients, source } = newClientsResponse.detection;
      const { results, successCount, errorCount } = newClientsResponse.processing;
      
      console.log(`🔍 Verificação de novos clientes concluída:`, {
        novos: newClientsCount,
        fonte: source,
        processamento: { sucessos: successCount, erros: errorCount }
      });
      
      if (newClientsCount > 0) {
        // Mostrar notificação para novos clientes detectados
        const clientsNames = newClients.map(c => c.nome_completo).join(', ');
        
        toast({
          title: `🎉 ${newClientsCount} novo(s) cliente(s) detectado(s)!`,
          description: `${clientsNames}. ${successCount > 0 ? `${successCount} reunião(ões) criada(s) automaticamente.` : 'Verifique as configurações do Google Calendar.'}`,
          duration: 8000,
        });
        
        // Invalidar cache do dashboard para atualizar a lista
        queryClientInstance.invalidateQueries({ queryKey: ['/api/dashboard-data'] });
        
        // Log detalhado dos resultados do processamento
        if (results && results.length > 0) {
          results.forEach(result => {
            if (result.success && result.calendarEvent) {
              console.log(`✅ Reunião criada para ${result.client.nome_completo}:`, result.calendarEvent.summary);
            } else if (!result.success) {
              console.warn(`❌ Erro ao processar ${result.client.nome_completo}:`, result.error);
            }
          });
        }
      }
    }
  }, [newClientsResponse, toast, queryClientInstance]);

  // Função para atualizar conexões manualmente
  const updateConnections = async () => {
    await refetchConnections();
    await refetchDashboard();
    await refetchCalendar();
    await refetchNewClients();
  };

  // Função para obter ícone de status
  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'connected':
        return <CheckCircle className="w-3 h-3 text-green-500" />;
      case 'partial':
        return <AlertTriangle className="w-3 h-3 text-yellow-500" />;
      case 'error':
        return <WifiOff className="w-3 h-3 text-red-500" />;
      default:
        return <WifiOff className="w-3 h-3 text-gray-400" />;
    }
  };

  // Função para obter cor do badge por status
  const getStatusBadgeVariant = (status: string) => {
    switch (status) {
      case 'connected':
        return 'default'; // Verde
      case 'partial':
        return 'secondary'; // Amarelo
      case 'error':
        return 'destructive'; // Vermelho
      default:
        return 'outline'; // Cinza
    }
  };

  // Função para calcular métricas baseadas em dados reais
  const calculateRealMetrics = (data: any[]) => {
    if (!data || data.length === 0) return null;
    
    const totalClients = data.length;
    const activeClients = data.filter(item => item.ativo).length;
    const totalMessages = data.reduce((sum, item) => sum + (item.total_mensagens_chat || 0), 0);
    const avgResponseTime = data.filter(item => item.ultimo_contato && item.primeiro_contato)
      .reduce((sum, item) => {
        const first = new Date(item.primeiro_contato);
        const last = new Date(item.ultimo_contato);
        return sum + (last.getTime() - first.getTime());
      }, 0) / totalClients;
    
    return [
      {
        title: 'Clientes Ativos',
        value: activeClients.toString(),
        change: `${Math.round((activeClients / totalClients) * 100)}%`,
        description: 'dos clientes totais',
        icon: MessageCircle,
        color: 'text-blue-500'
      },
      {
        title: 'Total de Mensagens',
        value: totalMessages.toString(),
        change: `+${Math.round(totalMessages / totalClients)}`,
        description: 'média por cliente',
        icon: TrendingUp,
        color: 'text-green-500'
      },
      {
        title: 'Clientes Cadastrados',
        value: totalClients.toString(),
        change: '+100%',
        description: 'base de dados',
        icon: DollarSign,
        color: 'text-secondary'
      },
      {
        title: 'Tempo Médio',
        value: `${Math.round(avgResponseTime / (1000 * 60 * 60))}h`,
        change: '-25%',
        description: 'tempo de ciclo',
        icon: Clock,
        color: 'text-primary'
      }
    ];
  };

  // CORREÇÃO: Usar dados reais quando disponíveis do Supabase
  // Aceitar qualquer fonte que contenha dados reais (dynamic_supabase, supabase)
  const isUsingRealData = dataSource && (dataSource.includes('supabase') || dataSource === 'real_data') && dashboardData && Array.isArray(dashboardData) && dashboardData.length > 0;
  const currentMetrics = isUsingRealData ? calculateRealMetrics(dashboardData) : null;

  // Dados mock para o dashboard
  const metrics = [
    {
      title: 'Conversas Hoje',
      value: '156',
      change: '+23%',
      description: 'vs ontem',
      icon: MessageCircle,
      color: 'text-blue-500'
    },
    {
      title: 'Taxa de Conversão',
      value: '27.4%',
      change: '+12%',
      description: 'vs semana passada',
      icon: TrendingUp,
      color: 'text-green-500'
    },
    {
      title: 'Receita do Mês',
      value: 'R$ 68.400',
      change: '+89%',
      description: 'vs mês anterior',
      icon: DollarSign,
      color: 'text-secondary'
    },
    {
      title: 'Tempo de Resposta',
      value: '2.3s',
      change: '-15%',
      description: 'média atual',
      icon: Clock,
      color: 'text-primary'
    }
  ];


  const recentActivities = [
    {
      title: 'Nova conversa iniciada',
      description: 'Cliente interessado em consultoria',
      time: '5 min atrás',
      type: 'conversation'
    },
    {
      title: 'Reunião agendada',
      description: 'Reunião com Dr. Silva para amanhã',
      time: '15 min atrás',
      type: 'calendar'
    },
    {
      title: 'Pagamento recebido',
      description: 'R$ 2.500 do cliente Premium',
      time: '1 hora atrás',
      type: 'payment'
    },
    {
      title: 'Novo lead qualificado',
      description: 'Lead com alto potencial identificado',
      time: '2 horas atrás',
      type: 'lead'
    }
  ];

  return (
    <div className="bg-luxury relative overflow-hidden">{/* Mobile-optimized container */}
      
      {/* Luxury Background Elements */}
      <div className="fixed inset-0 bg-gradient-to-br from-background via-background/98 to-muted/3" />
      
      {/* Premium Ambient Lights */}
      <div className="fixed top-0 left-1/3 w-96 h-96 bg-primary/4 rounded-full blur-3xl animate-float" />
      <div className="fixed bottom-0 right-1/3 w-80 h-80 bg-secondary/3 rounded-full blur-3xl animate-float" style={{ animationDelay: '3s' }} />

      <main className="relative z-10 container mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-8 space-y-6 lg:space-y-8 animate-fade-in">
        
        {/* Welcome Header */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-4xl font-black text-foreground tracking-tight gradient-text">
                Bem-vindo, {user?.name}
              </h1>
              <p className="text-xl text-muted-foreground/80 mt-2">
                Dashboard executivo para {client?.name}
              </p>
            </div>
            
            {/* Botão Atualizar Dados */}
            <Button 
              onClick={updateConnections}
              disabled={isUpdating}
              className="flex items-center space-x-2 min-w-fit"
              data-testid="button-update-data"
            >
              <RefreshCw className={`w-4 h-4 ${isUpdating ? 'animate-spin' : ''}`} />
              <span>{isUpdating ? 'Atualizando...' : 'Atualizar Dados'}</span>
            </Button>
          </div>
          
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="px-3 py-1">
              <Shield className="w-3 h-3 mr-1" />
              Plano {client?.plan_type?.toUpperCase()}
            </Badge>
            <Badge variant="secondary" className="px-3 py-1">
              {user?.role === 'admin' ? 'Administrador' : 'Visualizador'}
            </Badge>
            
            {/* Status das Conexões */}
            <div className="flex items-center space-x-2 ml-2">
              <Badge 
                variant={getStatusBadgeVariant(connectionStatus?.supabase?.status || 'unknown')} 
                className="px-2 py-1 text-xs"
                data-testid="badge-supabase-status"
              >
                {getStatusIcon(connectionStatus?.supabase?.status || 'unknown')}
                <span className="ml-1">Supabase</span>
              </Badge>
              
              <Badge 
                variant={getStatusBadgeVariant(connectionStatus?.google_calendar?.status || 'unknown')} 
                className="px-2 py-1 text-xs"
                data-testid="badge-calendar-status"
              >
                {getStatusIcon(connectionStatus?.google_calendar?.status || 'unknown')}
                <span className="ml-1">Calendar</span>
              </Badge>
              
              <Badge 
                variant={getStatusBadgeVariant(connectionStatus?.whatsapp?.status || 'unknown')} 
                className="px-2 py-1 text-xs"
                data-testid="badge-whatsapp-status"
              >
                {getStatusIcon(connectionStatus?.whatsapp?.status || 'unknown')}
                <span className="ml-1">WhatsApp</span>
              </Badge>
            </div>
          </div>
          
          {/* Indicador de fonte de dados */}
          {dataSource && (
            <div className="flex items-center space-x-2 text-sm text-muted-foreground">
              {isUsingRealData ? (
                <>
                  <Wifi className="w-4 h-4 text-green-500" />
                  <span>Dados em tempo real conectados ({dataSource})</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-4 h-4 text-orange-500" />
                  <span>Exibindo dados de demonstração ({dataSource})</span>
                </>
              )}
              {connectionStatus?.last_updated && (
                <span className="text-xs">• Última atualização: {new Date(connectionStatus.last_updated).toLocaleTimeString('pt-BR')}</span>
              )}
            </div>
          )}
        </div>

        {/* Status da Automação */}
        <Card className="glass-card border-border/20 mb-6">
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Activity className="w-5 h-5 text-secondary" />
              <span>Status da Automação de Detecção</span>
            </CardTitle>
            <CardDescription>
              Sistema automático de detecção e processamento de novos clientes
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoadingAutomationStatus ? (
              <div className="flex items-center space-x-2 text-muted-foreground">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Carregando status da automação...</span>
              </div>
            ) : automationStatusResponse?.success ? (
              <div className="space-y-4">
                {/* Status Geral */}
                <div className="flex items-center justify-between p-3 rounded-lg bg-muted/20">
                  <div className="flex items-center space-x-3">
                    {automationStatusResponse.automation.isRunning ? (
                      <Play className="w-5 h-5 text-green-500" />
                    ) : (
                      <Pause className="w-5 h-5 text-orange-500" />
                    )}
                    <div>
                      <div className="font-medium">
                        {automationStatusResponse.automation.isRunning ? 'Automação Ativa' : 'Automação Parada'}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        Verificação a cada {automationStatusResponse.automation.settings.detectionIntervalMinutes} minutos
                      </div>
                    </div>
                  </div>
                  <Badge 
                    variant={automationStatusResponse.automation.isRunning ? 'default' : 'secondary'}
                    className="px-3 py-1"
                  >
                    {automationStatusResponse.automation.isRunning ? 'RODANDO' : 'PARADO'}
                  </Badge>
                </div>

                {/* Estatísticas Globais */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="text-center p-3 rounded-lg bg-primary/5">
                    <div className="text-2xl font-bold text-primary">
                      {automationStatusResponse.automation.globalStats.totalExecutions}
                    </div>
                    <div className="text-sm text-muted-foreground">Execuções Totais</div>
                  </div>
                  <div className="text-center p-3 rounded-lg bg-green-500/5">
                    <div className="text-2xl font-bold text-green-600">
                      {automationStatusResponse.automation.globalStats.totalNewClientsDetected}
                    </div>
                    <div className="text-sm text-muted-foreground">Novos Clientes</div>
                  </div>
                  <div className="text-center p-3 rounded-lg bg-blue-500/5">
                    <div className="text-2xl font-bold text-blue-600">
                      {automationStatusResponse.automation.globalStats.totalEventsCreated}
                    </div>
                    <div className="text-sm text-muted-foreground">Eventos Criados</div>
                  </div>
                  <div className="text-center p-3 rounded-lg bg-red-500/5">
                    <div className="text-2xl font-bold text-red-600">
                      {automationStatusResponse.automation.globalStats.totalErrors}
                    </div>
                    <div className="text-sm text-muted-foreground">Erros</div>
                  </div>
                </div>

                {/* Status por Cliente */}
                {Object.entries(automationStatusResponse.automation.clientExecutions).length > 0 && (
                  <div className="space-y-2">
                    <h4 className="font-medium text-sm">Status por Tenant</h4>
                    {Object.entries(automationStatusResponse.automation.clientExecutions).map(([key, execution]: [string, any]) => (
                      <div key={key} className="flex items-center justify-between p-2 rounded border">
                        <div className="flex items-center space-x-3">
                          <Badge variant={
                            execution.status === 'running' ? 'default' : 
                            execution.status === 'error' ? 'destructive' : 'secondary'
                          }>
                            {execution.status}
                          </Badge>
                          <div>
                            <div className="font-medium text-sm">
                              Cliente {execution.clientId} / Tenant {execution.tenantId}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              Última execução: {execution.lastRun ? new Date(execution.lastRun).toLocaleString('pt-BR') : 'Nunca'}
                            </div>
                          </div>
                        </div>
                        <div className="text-right text-xs text-muted-foreground">
                          <div>Execuções: {execution.totalExecutions}</div>
                          <div>Novos: {execution.totalNewClientsDetected}</div>
                          <div>Eventos: {execution.totalEventsCreated}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Cache de Idempotência */}
                {automationStatusResponse.automation.idempotencyStats && (
                  <div className="flex items-center space-x-4 p-3 rounded-lg bg-muted/10">
                    <Zap className="w-5 h-5 text-yellow-500" />
                    <div>
                      <div className="font-medium text-sm">Cache de Idempotência</div>
                      <div className="text-xs text-muted-foreground">
                        {automationStatusResponse.automation.idempotencyStats.totalEvents} eventos registrados, 
                        {automationStatusResponse.automation.idempotencyStats.recentEvents} recentes
                      </div>
                    </div>
                  </div>
                )}

                {/* Configurações */}
                <div className="text-xs text-muted-foreground space-y-1">
                  <div>Intervalo de Detecção: {automationStatusResponse.automation.config.detectionIntervalMinutes} minutos</div>
                  <div>Processamento: {automationStatusResponse.automation.config.processingEnabled ? 'Habilitado' : 'Desabilitado'}</div>
                  <div>Persistência: {automationStatusResponse.automation.config.persistState ? 'Ativa' : 'Inativa'}</div>
                  <div>Máx. Tentativas: {automationStatusResponse.automation.config.maxRetries}</div>
                </div>
              </div>
            ) : (
              <div className="flex items-center space-x-2 text-muted-foreground">
                <AlertTriangle className="w-4 h-4 text-red-500" />
                <span>Erro ao carregar status da automação</span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Métricas Principais */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {(currentMetrics || metrics).map((metric, index) => (
            <Card key={index} className="glass-card border-border/20 hover:shadow-luxury transition-elegant" data-testid={`card-metric-${index}`}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-semibold text-muted-foreground">
                  {metric.title}
                </CardTitle>
                <metric.icon className={`h-4 w-4 ${metric.color}`} />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-black gradient-text mb-1" data-testid={`text-metric-value-${index}`}>{metric.value}</div>
                <div className="flex items-center space-x-1">
                  <ArrowUpRight className="w-3 h-3 text-green-500" />
                  <span className="text-xs text-green-500 font-medium">{metric.change}</span>
                  <span className="text-xs text-muted-foreground">{metric.description}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Atividades Recentes */}
        <div className="grid grid-cols-1 gap-6">
          
          {/* Atividades Recentes */}
          <Card className="glass-card border-border/20">
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <BarChart3 className="w-5 h-5 text-secondary" />
                <span>Atividades Recentes</span>
              </CardTitle>
              <CardDescription>Últimas ações no seu sistema</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {recentActivities.map((activity, index) => (
                  <div key={index} className="flex items-start space-x-3 p-3 rounded-lg hover:bg-muted/20 transition-colors" data-testid={`activity-${index}`}>
                    <div className="w-8 h-8 bg-primary/10 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                      {activity.type === 'conversation' && <MessageCircle className="w-4 h-4 text-primary" />}
                      {activity.type === 'calendar' && <Calendar className="w-4 h-4 text-primary" />}
                      {activity.type === 'payment' && <DollarSign className="w-4 h-4 text-primary" />}
                      {activity.type === 'lead' && <Users className="w-4 h-4 text-primary" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">{activity.title}</p>
                      <p className="text-xs text-muted-foreground">{activity.description}</p>
                      <p className="text-xs text-muted-foreground mt-1">{activity.time}</p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Quick Actions */}
        <Card className="glass-card border-border/20">
          <CardHeader>
            <CardTitle>Ações Rápidas</CardTitle>
            <CardDescription>Acesse as principais funcionalidades do sistema</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Button className="h-20 flex-col space-y-2" variant="outline" data-testid="button-analysis" onClick={() => navigate('/analise')}>
                <BarChart3 className="w-6 h-6" />
                <span>Ver Análises</span>
              </Button>
              <Button className="h-20 flex-col space-y-2" variant="outline" data-testid="button-clients" onClick={() => navigate('/clients')}>
                <Users className="w-6 h-6" />
                <span>Gerenciar Clientes</span>
              </Button>
              <Button className="h-20 flex-col space-y-2" variant="outline" data-testid="button-calendar" onClick={() => navigate('/calendar')}>
                <Calendar className="w-6 h-6" />
                <span>Calendário</span>
              </Button>
              <Button className="h-20 flex-col space-y-2" variant="outline" data-testid="button-settings" onClick={() => navigate('/settings')}>
                <Settings className="w-6 h-6" />
                <span>Configurações</span>
              </Button>
            </div>
          </CardContent>
        </Card>

      </main>
    </div>
  );
};

export default Dashboard;