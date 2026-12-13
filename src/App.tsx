import { useState } from 'react';
import {
  BookOpen,
  CalendarRange,
  FolderOpen,
  Home,
  LogOut,
  Menu,
  Package,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { DriveRecipesView } from './components/DriveRecipesView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeView } from './components/HomeView';
import { HouseholdModal, PendingInviteModal } from './components/HouseholdModal';
import { InventoryView } from './components/InventoryView';
import { PantrySuggestionsView } from './components/PantrySuggestionsView';
import { PlannerView } from './components/PlannerView';
import { RecipesView } from './components/RecipesView';
import { KitchenProvider, useKitchen } from './context/KitchenContext';

type WorkspaceTab = 'home' | 'planner' | 'suggestions' | 'recipes' | 'inventory' | 'drive';

function KitchenWorkspace() {
  const {
    user,
    authReady,
    dataLoading,
    household,
    householdMembers,
    recipes,
    inventory,
    logout,
  } = useKitchen();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [householdModalOpen, setHouseholdModalOpen] = useState(false);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F7F8F7] flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Initializing workspace...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const navItems: {
    id: WorkspaceTab;
    label: string;
    icon: typeof CalendarRange;
    count?: number;
  }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'planner', label: 'Weekly Planner', icon: CalendarRange },
    { id: 'suggestions', label: 'Pantry Matches', icon: Sparkles },
    { id: 'recipes', label: 'Recipes', icon: BookOpen, count: recipes.length },
    { id: 'inventory', label: 'Pantry & Freezer', icon: Package, count: inventory.length },
    { id: 'drive', label: 'Drive "Recipes"', icon: FolderOpen },
  ];

  const activeLabel = navItems.find((n) => n.id === activeTab)?.label || 'Workspace';

  return (
    <div className="min-h-screen bg-[#F7F8F7] text-slate-900 flex print:block print:bg-white">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen print:hidden">
        <div className="px-6 py-5 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap hover:text-emerald-800 transition-colors cursor-pointer"
          >
            Shelf &amp; Skillet
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1" aria-label="Primary navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-800 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 whitespace-nowrap">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {typeof item.count === 'number' && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      active ? 'text-emerald-100' : 'text-slate-400'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-900 truncate">
              {user.displayName || 'Home Kitchen'}
            </p>
            <p className="text-xs text-slate-500 truncate">{user.email}</p>
            {household && (
              <p className="text-[11px] text-emerald-800 font-medium truncate mt-1 tabular-nums">
                {household.name} · {householdMembers.length}{' '}
                {householdMembers.length === 1 ? 'member' : 'members'}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setHouseholdModalOpen(true)}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Users className="w-3.5 h-3.5" />
            Family Sharing
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[80vw] bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-display text-lg font-bold text-slate-900">
                Shelf &amp; Skillet
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg ${
                      active
                        ? 'bg-emerald-800 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {typeof item.count === 'number' && (
                      <span className="text-xs font-mono tabular-nums">{item.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setHouseholdModalOpen(true);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5" />
                Family Sharing
              </button>
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: clean single row */}
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-8 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-slate-500 truncate">
              Kitchen / <span className="text-slate-900 font-semibold">{activeLabel}</span>
            </span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() =>
                setActiveTab(activeTab === 'inventory' ? 'suggestions' : 'inventory')
              }
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {activeTab === 'inventory' ? 'View Pantry Matches' : 'Update Pantry Stock'}
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-[1280px] w-full mx-auto px-6 py-8 print:max-w-none print:p-0">
          {dataLoading ? (
            <div className="space-y-4">
              <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
              <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : (
            <>
              {activeTab === 'home' && (
                <HomeView
                  onNavigate={setActiveTab}
                  onOpenHousehold={() => setHouseholdModalOpen(true)}
                />
              )}
              {activeTab === 'planner' && <PlannerView />}
              {activeTab === 'suggestions' && (
                <PantrySuggestionsView onOpenPlanner={() => setActiveTab('planner')} />
              )}
              {activeTab === 'recipes' && <RecipesView />}
              {activeTab === 'inventory' && <InventoryView />}
              {activeTab === 'drive' && (
                <DriveRecipesView onOpenRecipes={() => setActiveTab('recipes')} />
              )}
            </>
          )}
        </main>
      </div>

      <PendingInviteModal />
      <HouseholdModal
        isOpen={householdModalOpen}
        onClose={() => setHouseholdModalOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <KitchenProvider>
        <KitchenWorkspace />
      </KitchenProvider>
    </ErrorBoundary>
  );
}
