import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Brain,
  BookOpen,
  Briefcase,
  Calendar,
  Compass,
  FileSearch,
  FlaskConical,
  Globe,
  Landmark,
  LayoutDashboard,
  Layers,
  Menu,
  Moon,
  Newspaper,
  Scale,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import type { Instrument } from './shared/types.ts';
import { apiRequest } from './client/api.ts';
import {
  AssetExplorerWorkspace,
  DashboardWorkspace,
  EconomicCalendarWorkspace,
  InstrumentResearchWorkspace,
  ScannerWorkspace,
} from './client/components/MarketWorkspaces.tsx';
import {
  AiBrainWorkspace,
  BacktestWorkspace,
  NewsMacroWorkspace,
  QuantLabWorkspace,
} from './client/components/AiAndQuantWorkspaces.tsx';
import {
  PaperTradingAndReplayWorkspace,
  RiskGuardianWorkspace,
} from './client/components/TradingAndRiskWorkspaces.tsx';
import {
  FinanceCopilotWorkspace,
  FundsSipBondsWorkspace,
  GovernanceAndSecurityWorkspace,
  PortfolioDigitalTwinWorkspace,
  WealthTaxJournalWorkspace,
} from './client/components/WealthAndGovernanceWorkspaces.tsx';
import {
  BetaOperationsAndAccountWorkspace,
  DigitalTwinLabWorkspace,
  InstitutionalResearchWorkspace,
} from './client/components/Milestone13Workspaces.tsx';
import {
  BetaOnboardingAndCommercialWorkspace,
  PlatformReadinessAndAiQualityWorkspace,
} from './client/components/Milestone14Workspaces.tsx';
import { ReleaseExecutionAndPilotWorkspace } from './client/components/Milestone15Workspace.tsx';

type NavGroup = {
  heading: string;
  items: Array<{ id: string; label: string; icon: React.ComponentType<{ className?: string }> }>;
};

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'Markets & Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'explorer', label: 'Global Markets & Assets', icon: Globe },
      { id: 'scanner', label: 'Multi-Asset Scanner', icon: Compass },
      { id: 'calendar', label: 'Economic Calendar', icon: Calendar },
    ],
  },
  {
    heading: 'Research & AI Brain',
    items: [
      { id: 'research', label: 'Instrument Research', icon: FileSearch },
      { id: 'institutional-research', label: 'Company Dossier & Reports', icon: BookOpen },
      { id: 'news', label: 'News & Macro', icon: Newspaper },
      { id: 'ai-brain', label: 'TITAN AI Brain', icon: Brain },
    ],
  },
  {
    heading: 'Quant & Execution Lab',
    items: [
      { id: 'quant', label: 'Quant Lab & Tournament', icon: FlaskConical },
      { id: 'backtest', label: 'Strategy & Backtesting', icon: BarChart3 },
      { id: 'paper-trading', label: 'Paper Trading & Replay', icon: Activity },
    ],
  },
  {
    heading: 'Capital & Wealth',
    items: [
      { id: 'risk', label: 'Risk Guardian', icon: ShieldCheck },
      { id: 'portfolio', label: 'Portfolio & Digital Twin', icon: Briefcase },
      { id: 'digital-twin-lab', label: 'Digital Twin Stress Lab', icon: Layers },
      { id: 'funds', label: 'Funds, SIP & Bonds', icon: Landmark },
      { id: 'wealth', label: 'Goals, Tax & Journal', icon: Wallet },
      { id: 'copilot', label: 'Finance Copilot', icon: Sparkles },
    ],
  },
  {
    heading: 'Security & Governance',
    items: [
      { id: 'governance', label: 'Security, Brokers & Audit', icon: Scale },
      { id: 'beta-ops', label: 'Beta Ops, Feeds & Account', icon: Server },
      { id: 'beta-onboarding', label: 'Beta Onboarding & Plans', icon: Compass },
      { id: 'readiness-ai-quality', label: 'Readiness & AI Quality', icon: ShieldCheck },
      { id: 'release-pilot', label: 'Release, Pentest & DR Pilot', icon: Server },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedInstrumentId, setSelectedInstrumentId] = useState('inst-nasdaq-msft');
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [darkMode, setDarkMode] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authState, setAuthState] = useState<{
    authenticated: boolean;
    user: { id: string; email: string; displayName: string; role: string } | null;
    requiresFirstRunBootstrap: boolean;
    envPasscodeManaged: boolean;
  }>({
    authenticated: false,
    user: null,
    requiresFirstRunBootstrap: false,
    envPasscodeManaged: false,
  });

  const refreshAuth = async () => {
    try {
      const res = await apiRequest<typeof authState>('/auth/status');
      setAuthState(res.data);
    } catch {
      // ignore transient startup check
    }
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    void refreshAuth();
    apiRequest<{ items: Instrument[] }>('/instruments')
      .then((res) => setInstruments(res.data.items))
      .catch(() => {});
  }, []);

  const handleSelectInstrument = (id: string) => {
    setSelectedInstrumentId(id);
    setActiveTab('research');
    setMobileMenuOpen(false);
  };

  const handleRunAi = (id: string) => {
    setSelectedInstrumentId(id);
    setActiveTab('ai-brain');
  };

  const handleTradePaper = (id: string) => {
    setSelectedInstrumentId(id);
    setActiveTab('paper-trading');
  };

  const currentNav = ALL_NAV_ITEMS.find((i) => i.id === activeTab);
  const isAdmin = authState.user?.role === 'ADMIN';
  const isAnalystOrAdmin = authState.user?.role === 'ADMIN' || authState.user?.role === 'ANALYST';

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-14 px-5 flex items-center border-b border-slate-200 dark:border-slate-800">
          <button
            onClick={() => setActiveTab('dashboard')}
            className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
          >
            PROJECT TITAN
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-6">
          {NAV_GROUPS.map((group) => (
            <div key={group.heading}>
              <p className="px-2.5 mb-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                {group.heading}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveTab(item.id)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-md transition-colors text-left ${
                        active
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
          <p className="font-medium text-slate-700 dark:text-slate-300">Intelligence Before Investment</p>
          <p>Research & Paper Simulation · Live broker execution locked</p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="text-base font-bold tracking-tight">PROJECT TITAN</span>
              <button onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-5">
              {NAV_GROUPS.map((group) => (
                <div key={group.heading}>
                  <p className="px-2.5 mb-1.5 text-[11px] font-semibold text-slate-400">{group.heading}</p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          onClick={() => { setActiveTab(item.id); setMobileMenuOpen(false); }}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-md text-left ${
                            activeTab === item.id
                              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Canvas */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline font-medium text-slate-900 dark:text-slate-100">PROJECT TITAN</span>
              <span className="hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentNav?.label ?? 'Dashboard'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Simulated Research Data · Non-Advisory
            </span>
            <button
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle color theme"
              className="p-2 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              onClick={() => setActiveTab('governance')}
              className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md hover:opacity-90 whitespace-nowrap shrink-0"
            >
              {authState.authenticated && authState.user ? `${authState.user.role}` : 'Sign In / Claim Admin'}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardWorkspace onSelectInstrument={handleSelectInstrument} onNavigate={setActiveTab} />
          )}
          {activeTab === 'explorer' && <AssetExplorerWorkspace onSelectInstrument={handleSelectInstrument} />}
          {activeTab === 'scanner' && <ScannerWorkspace onSelectInstrument={handleSelectInstrument} />}
          {activeTab === 'calendar' && <EconomicCalendarWorkspace />}
          {activeTab === 'research' && (
            <InstrumentResearchWorkspace
              instrumentId={selectedInstrumentId}
              onSelectInstrument={handleSelectInstrument}
              onRunAiForInstrument={handleRunAi}
              onTradePaperInstrument={handleTradePaper}
            />
          )}
          {activeTab === 'institutional-research' && (
            <InstitutionalResearchWorkspace
              initialInstrumentId={selectedInstrumentId}
              instruments={instruments}
            />
          )}
          {activeTab === 'news' && <NewsMacroWorkspace />}
          {activeTab === 'ai-brain' && (
            <AiBrainWorkspace initialInstrumentId={selectedInstrumentId} instruments={instruments} />
          )}
          {activeTab === 'quant' && <QuantLabWorkspace isAdmin={isAdmin} />}
          {activeTab === 'backtest' && <BacktestWorkspace instruments={instruments} />}
          {activeTab === 'paper-trading' && (
            <PaperTradingAndReplayWorkspace initialInstrumentId={selectedInstrumentId} instruments={instruments} />
          )}
          {activeTab === 'risk' && (
            <RiskGuardianWorkspace isAdmin={isAdmin} isAnalystOrAdmin={isAnalystOrAdmin} />
          )}
          {activeTab === 'portfolio' && (
            <PortfolioDigitalTwinWorkspace onSelectInstrument={handleSelectInstrument} />
          )}
          {activeTab === 'digital-twin-lab' && <DigitalTwinLabWorkspace />}
          {activeTab === 'funds' && <FundsSipBondsWorkspace onSelectInstrument={handleSelectInstrument} />}
          {activeTab === 'wealth' && <WealthTaxJournalWorkspace />}
          {activeTab === 'copilot' && <FinanceCopilotWorkspace />}
          {activeTab === 'governance' && (
            <GovernanceAndSecurityWorkspace authState={authState} onAuthChanged={refreshAuth} />
          )}
          {activeTab === 'beta-ops' && (
            <BetaOperationsAndAccountWorkspace authState={authState} onAuthChanged={refreshAuth} />
          )}
          {activeTab === 'beta-onboarding' && <BetaOnboardingAndCommercialWorkspace authState={authState} />}
          {activeTab === 'readiness-ai-quality' && <PlatformReadinessAndAiQualityWorkspace authState={authState} />}
          {activeTab === 'release-pilot' && <ReleaseExecutionAndPilotWorkspace authState={authState} />}
        </main>
      </div>
    </div>
  );
}
