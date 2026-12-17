import { useEffect, useState, useCallback, useMemo } from 'react';
import type { Customer } from './types/database';
import {
  getSupabase,
  clearLocalAuthStorage,
  setActiveSession,
  getStoredSessionFromLocalStorage,
} from './lib/supabase';
import { Navbar, type TabType } from './components/Navbar';
import { getAdminTabFromPath, syncAdminTabUrl } from './lib/tabRouting';
import { Login } from './components/Login';
import { OverviewTab } from './components/OverviewTab';
import { GuestsTab } from './components/GuestsTab';
import { GuestLinksTab } from './components/GuestLinksTab';
import { TableManagementTab } from './components/TableManagementTab';
import { TutorialTab } from './components/TutorialTab';
import { CustomerAdminTab } from './components/CustomerAdminTab';
import { GiftsTab } from './components/GiftsTab';
import { ConfigModal } from './components/ConfigModal';
import { EntrancePassModal } from './components/EntrancePassModal';
import {
  parseGuestPassUrl,
  decodeGuestCode,
  decodeGuestQuota,
  generateGuestPassId,
} from './lib/guestCode';
import { DEMO_CUSTOMER } from './data/demoData';
import {
  isQrCheckinEnabled,
  isTableManagementEnabled,
  isGuestCategoryEnabled,
  isEventFilterEnabled,
  isGiftConfirmEnabled,
  syncGiftConfirmFlagFromCloud,
} from './lib/tableSync';
import {
  Loader2,
  Shield,
  FolderX,
  Copy,
  Check,
  AlertTriangle,
  RotateCw,
  CheckCircle2,
  Info,
  XCircle,
} from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import type { ToastType } from './lib/toast';

interface ActiveToast {
  id: string;
  message: string;
  type: ToastType;
}

export function App() {
  const [session, setSession] = useState<Session | null>(() => {
    const stored = getStoredSessionFromLocalStorage();
    if (stored) {
      setActiveSession(stored);
      return stored;
    }
    return null;
  });
  const [authLoading, setAuthLoading] = useState<boolean>(() => {
    const stored = getStoredSessionFromLocalStorage();
    return !stored;
  });
  const [customers, setCustomers] = useState<Customer[]>(() => {
    try {
      const cached = localStorage.getItem('joyever_cached_customers');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [customersLoading, setCustomersLoading] = useState<boolean>(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(() => {
    try {
      const cached = localStorage.getItem('joyever_cached_customers');
      const list: Customer[] = cached ? JSON.parse(cached) : [];
      const savedId = localStorage.getItem('last_selected_customer_id');
      return list.find((c) => c.id === savedId) || list[0] || null;
    } catch {
      return null;
    }
  });
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    const stored = getStoredSessionFromLocalStorage();
    const uid = stored?.user?.id;
    const email = stored?.user?.email?.toLowerCase();
    return (
      uid === '588f3f17-6a41-4d87-ae68-1daba86f5f92' ||
      email === 'vincentiusmulyadiz@gmail.com'
    );
  });
  const [activeTab, setActiveTab] = useState<TabType>(() =>
    typeof window !== 'undefined' ? getAdminTabFromPath(window.location.pathname) : 'overview'
  );
  const [configOpen, setConfigOpen] = useState<boolean>(false);
  const [copiedUid, setCopiedUid] = useState<boolean>(false);
  const [copiedSql, setCopiedSql] = useState<boolean>(false);

  // Super Admin Check (strictly limited to master account)
  const isSuperAdmin = useMemo(() => {
    const uid = session?.user?.id;
    const email = session?.user?.email?.toLowerCase();
    return (
      uid === '588f3f17-6a41-4d87-ae68-1daba86f5f92' ||
      email === 'vincentiusmulyadiz@gmail.com'
    );
  }, [session]);

  // Check if active selected customer has features enabled
  const [featureToggledTick, setFeatureToggledTick] = useState(0);

  useEffect(() => {
    const handleToggled = () => setFeatureToggledTick((t) => t + 1);
    window.addEventListener('joyever:feature-toggled', handleToggled);
    window.addEventListener('joyever:qr-checkin-toggled', handleToggled);
    return () => {
      window.removeEventListener('joyever:feature-toggled', handleToggled);
      window.removeEventListener('joyever:qr-checkin-toggled', handleToggled);
    };
  }, []);

  const hasQrCheckin = useMemo(
    () => (selectedCustomer ? isQrCheckinEnabled(selectedCustomer) : false),
    [selectedCustomer, featureToggledTick]
  );

  const hasTableManagement = useMemo(
    () => (selectedCustomer ? isTableManagementEnabled(selectedCustomer) : false),
    [selectedCustomer, featureToggledTick]
  );

  const hasGuestCategory = useMemo(
    () => (selectedCustomer ? isGuestCategoryEnabled(selectedCustomer) : false),
    [selectedCustomer, featureToggledTick]
  );

  const hasEventFilter = useMemo(
    () => (selectedCustomer ? isEventFilterEnabled(selectedCustomer) : false),
    [selectedCustomer, featureToggledTick]
  );

  const hasGiftConfirm = useMemo(
    () => (selectedCustomer ? isGiftConfirmEnabled(selectedCustomer) : false),
    [selectedCustomer, featureToggledTick]
  );

  // Sinkronkan toggle Wedding Gift dari cloud saat undangan dipilih (perangkat baru / akun pasangan)
  useEffect(() => {
    if (!selectedCustomer) return;
    let alive = true;
    syncGiftConfirmFlagFromCloud(selectedCustomer).then(() => {
      if (alive) setFeatureToggledTick((t) => t + 1);
    });
    return () => {
      alive = false;
    };
  }, [selectedCustomer]);

  const navigateToTab = useCallback((nextTab: TabType) => {
    setActiveTab(nextTab);
    syncAdminTabUrl(nextTab);
  }, []);

  useEffect(() => {
    // Normalize unknown paths cleanly to '/' on initial load
    syncAdminTabUrl(getAdminTabFromPath(window.location.pathname), true);

    const handlePopState = () => {
      setActiveTab(getAdminTabFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (selectedCustomer && !hasTableManagement && activeTab === 'tables') {
      setActiveTab('overview');
      syncAdminTabUrl('overview', true);
    }
    if (!isAdmin && activeTab === 'customers') {
      setActiveTab('overview');
      syncAdminTabUrl('overview', true);
    }
  }, [selectedCustomer, hasTableManagement, isAdmin, activeTab]);

  // Global Toast state
  const [toasts, setToasts] = useState<ActiveToast[]>([]);

  // Check if opened in Direct Entrance Pass View (?pass=... or ?c=... or /myqrcode)
  const standalonePassInfo = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const url = window.location.href;
    const params = new URLSearchParams(window.location.search);
    const passQuery = params.get('pass');
    const cQuery = params.get('c') || params.get('code');
    const toQuery = params.get('to');

    if (passQuery || cQuery || toQuery || url.includes('myqrcode/')) {
      const parsed = parseGuestPassUrl(url);
      const code = cQuery || parsed?.code || '';
      const guestName =
        toQuery || parsed?.guestName || (code ? decodeGuestCode(code) : null) || 'Tamu Undangan';
      const quota = code ? decodeGuestQuota(code) : 2;
      const passId = passQuery || parsed?.passId || generateGuestPassId(guestName, parsed?.slug);

      return {
        name: guestName,
        code,
        passId,
        max_guests: quota || 2,
        category: 'VIP',
      };
    }
    return null;
  }, []);

  useEffect(() => {
    const handleToastEvent = (e: Event) => {
      const customEvent = e as CustomEvent<{ message: string; type: ToastType }>;
      if (customEvent.detail) {
        const id = `toast-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
        const newToast: ActiveToast = {
          id,
          message: customEvent.detail.message,
          type: customEvent.detail.type || 'success',
        };
        setToasts((prev) => [...prev, newToast]);
        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, 3200);
      }
    };

    window.addEventListener('app-toast', handleToastEvent);
    return () => {
      window.removeEventListener('app-toast', handleToastEvent);
    };
  }, []);

  const checkSession = useCallback(async () => {
    try {
      const supabase = getSupabase();
      const { data } = await supabase.auth.getSession();
      setActiveSession(data.session);
      setSession(data.session);
    } catch (err) {
      console.error('Session error:', err);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    // Safety release: ensure authLoading never blocks screen if network hangs
    const safetyTimer = setTimeout(() => {
      setAuthLoading(false);
    }, 1500);

    checkSession().finally(() => clearTimeout(safetyTimer));

    const supabase = getSupabase();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      setActiveSession(currentSession);
      setSession(currentSession);
      if (!currentSession) {
        setCustomers([]);
        setSelectedCustomer(null);
        setIsAdmin(false);
      }
    });

    return () => {
      clearTimeout(safetyTimer);
      subscription.unsubscribe();
    };
  }, [checkSession]);

  const checkAdminStatus = useCallback(async (userId: string) => {
    if (userId === '588f3f17-6a41-4d87-ae68-1daba86f5f92') {
      setIsAdmin(true);
      return;
    }
    try {
      const supabase = getSupabase();
      const queryPromise = supabase
        .from('admins')
        .select('user_id')
        .eq('user_id', userId)
        .maybeSingle();
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Admin check timeout')), 4000)
      );
      const { data, error } = await Promise.race([queryPromise, timeoutPromise]);

      if (error) {
        setIsAdmin(false);
        return;
      }
      setIsAdmin(!!data);
    } catch {
      setIsAdmin(false);
    }
  }, []);

  const [customersError, setCustomersError] = useState<string | null>(null);
  const currentUserId = session?.user?.id;

  const fetchCustomers = useCallback(async (retryCount = 0) => {
    if (!currentUserId) return;
    setCustomersLoading(true);
    setCustomersError(null);

    try {
      const supabase = getSupabase();

      const queryPromise = supabase
        .from('customers')
        .select('*')
        .order('couple_names', { ascending: true });
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error('Batas waktu tunggu server habis. Silakan klik Refresh.')),
          12000
        )
      );

      const { data, error } = await Promise.race([queryPromise, timeoutPromise]);

      if (error) {
        // Jika token sesi kadaluwarsa saat baru dibuka di mobile, refresh token 1x lalu ulangi otomatis
        if (
          retryCount === 0 &&
          (error.code === 'PGRST301' || error.message.toLowerCase().includes('jwt'))
        ) {
          const { data: refreshed } = await supabase.auth.refreshSession();
          if (refreshed?.session) {
            setActiveSession(refreshed.session);
            setSession(refreshed.session);
            return fetchCustomers(1);
          }
        }
        console.error('Error fetching customers:', error.message);
        setCustomers((prev) => {
          if (prev.length === 0) {
            setCustomersError(error.message);
          }
          return prev;
        });
        return;
      }

      const list: Customer[] = (data as Customer[]) || [];
      setCustomers(list);
      try {
        localStorage.setItem('joyever_cached_customers', JSON.stringify(list));
      } catch {
        // ignore storage errors
      }

      if (list.length > 0) {
        const savedId = localStorage.getItem('last_selected_customer_id');
        const savedCustomer = savedId ? list.find((c) => c.id === savedId) : null;
        const ownCustomer = list.find((c) => c.owner_id === currentUserId);
        setSelectedCustomer((prev) => {
          if (prev && list.some((c) => c.id === prev.id)) {
            return list.find((c) => c.id === prev.id) || savedCustomer || ownCustomer || list[0];
          }
          return savedCustomer || ownCustomer || list[0];
        });
      } else {
        setSelectedCustomer(null);
      }
    } catch (err: unknown) {
      const rawMsg = err instanceof Error ? err.message : 'Gagal memuat data pelanggan';
      console.error('Error fetching customers:', err);

      // Otomatis coba lagi 1x jika koneksi Safari/mobile lambat, terputus, atau timeout
      if (retryCount === 0) {
        setTimeout(() => {
          fetchCustomers(1);
        }, 500);
        return;
      }

      const friendlyMsg = rawMsg.includes('Load failed')
        ? 'Koneksi jaringan terputus atau tidak stabil (Load failed). Silakan klik tombol Refresh di bawah.'
        : rawMsg;

      setCustomers((prev) => {
        if (prev.length === 0) {
          setCustomersError(friendlyMsg);
        }
        return prev;
      });
    } finally {
      setCustomersLoading(false);
    }
  }, [currentUserId]);

  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);

  useEffect(() => {
    if (currentUserId && !isDemoMode) {
      checkAdminStatus(currentUserId);
      fetchCustomers();
    }
  }, [currentUserId, isDemoMode, checkAdminStatus, fetchCustomers]);

  const handleLogout = async () => {
    // 1. Kosongkan state dan hapus sesi lokal secara instan agar tombol Logout tidak pernah macet
    setIsDemoMode(false);
    setActiveSession(null);
    setSession(null);
    setCustomers([]);
    setSelectedCustomer(null);
    setIsAdmin(false);
    setCustomersLoading(false);
    clearLocalAuthStorage();

    // 2. Bersihkan state klien Supabase di latar belakang dengan pengaman waktu
    try {
      const supabase = getSupabase();
      await Promise.race([
        supabase.auth.signOut({ scope: 'local' }),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  // Direct Entrance Pass view
  if (standalonePassInfo) {
    const activeCust = selectedCustomer || customers[0] || DEMO_CUSTOMER;
    return (
      <div className="min-h-screen bg-stone-900 flex items-center justify-center p-4">
        <EntrancePassModal
          guest={standalonePassInfo}
          customer={activeCust}
          onClose={() => {
            const newUrl = new URL(window.location.href);
            newUrl.searchParams.delete('pass');
            newUrl.searchParams.delete('c');
            newUrl.searchParams.delete('code');
            newUrl.searchParams.delete('to');
            window.history.replaceState({}, '', newUrl.pathname);
            window.location.reload();
          }}
        />
      </div>
    );
  }

  // 1. Initial loading screen
  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#0E435A] flex flex-col items-center justify-center p-4 select-none">
        <img
          src="/logo-joyever-clean.png"
          alt="Joyever"
          className="h-12 w-auto object-contain animate-pulse"
          onError={(e) => {
            (e.target as HTMLImageElement).src = '/logo.png';
          }}
        />
        <span className="mt-4 text-[11px] tracking-[0.25em] font-medium text-[#DFD0B8]/75">
          loading
        </span>
      </div>
    );
  }

  // 2. Unauthenticated: Login screen
  if (!session) {
    return (
      <Login
        onSuccess={(newSession) => {
          if (newSession) {
            setActiveSession(newSession);
            setSession(newSession);
          } else {
            checkSession();
          }
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#f9f6ee] text-[#0e2c34] flex flex-col selection:bg-[#cfe6ec] selection:text-[#0b2931]">
      {/* Top Navigation & Mobile Bottom Nav */}
      <Navbar
        customers={customers}
        selectedCustomer={selectedCustomer}
        onSelectCustomer={(c) => {
                  setSelectedCustomer(c);
                  if (c?.id) localStorage.setItem('last_selected_customer_id', c.id);
                }}
        isAdmin={isAdmin}
        activeTab={activeTab}
        onSelectTab={navigateToTab}
        userEmail={session.user.email || null}
        onLogout={handleLogout}
        canConfigureSupabase={isSuperAdmin}
        onOpenConfig={() => {
          if (isSuperAdmin) setConfigOpen(true);
        }}
        hasQrCheckin={hasQrCheckin}
        hasTableManagement={hasTableManagement}
        hasGiftConfirm={hasGiftConfirm}
      />

      {/* Main Content Area: pb-24 on mobile so bottom nav does not obstruct content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 md:pb-10">
        {customersLoading && customers.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center text-[#5e7d87] space-y-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#0f3b47]/70" />
            <span className="text-[11px] tracking-widest font-medium text-[#0f3b47]/70">loading</span>
          </div>
        ) : activeTab === 'customers' && isAdmin ? (
          <CustomerAdminTab
            customers={customers}
            onRefreshCustomers={fetchCustomers}
            currentUserId={session.user.id}
          />
        ) : activeTab === 'tutorial' ? (
          <TutorialTab onSelectTab={navigateToTab} />
        ) : customers.length === 0 ? (
          /* Empty or Error state */
          <div className="max-w-xl mx-auto my-10 bg-[#fffdfa] border border-[#e3dac8] rounded-3xl p-6 sm:p-8 space-y-5 shadow-md">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 rounded-2xl bg-[#f0ebd9] border border-[#d8cdb8] text-[#0f3b47] flex items-center justify-center mx-auto">
                {customersError ? <AlertTriangle className="w-7 h-7 text-rose-600" /> : <FolderX className="w-7 h-7" />}
              </div>
              <h2 className="text-xl font-bold text-[#0e2c34]">
                {customersError ? 'Gagal memuat daftar undangan' : 'Belum ada undangan untuk akun ini'}
              </h2>
              <p className="text-xs text-[#5e7d87] max-w-md mx-auto leading-relaxed">
                {customersError ? (
                  <>Terjadi gangguan koneksi saat mengambil data untuk akun <span className="text-[#0e2c34] font-mono font-bold">{session.user.email}</span>.</>
                ) : (
                  <>Akun <span className="text-[#0e2c34] font-mono font-bold">{session.user.email}</span> belum terhubung ke data undangan di database.</>
                )}
              </p>
            </div>

            {customersError && (
              <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 text-xs flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold text-rose-900">Pesan Error Database Supabase:</p>
                  <p className="font-mono text-[11px]">{customersError}</p>
                </div>
              </div>
            )}

            {!customersError && (
              <>
                {/* Kotak Informasi Akun & UID */}
                <div className="bg-[#faf6ee] p-4 rounded-2xl border border-[#d8cdb8] space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#5e7d87] font-bold">UID Akun Anda:</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(session.user.id);
                        setCopiedUid(true);
                        setTimeout(() => setCopiedUid(false), 2000);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                        copiedUid
                          ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                          : 'bg-[#f0ebd9] border-[#d8cdb8] text-[#0f3b47] hover:bg-[#e6deca]'
                      }`}
                    >
                      {copiedUid ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedUid ? 'Tersalin!' : 'Salin UID'}</span>
                    </button>
                  </div>
                  <p className="font-mono text-[#0e2c34] font-bold text-[11px] break-all bg-[#fffdfa] p-2.5 rounded-xl border border-[#ded4be]">
                    {session.user.id}
                  </p>
                </div>

                {/* Petunjuk SQL Cepat */}
                <div className="bg-[#faf6ee] p-4 rounded-2xl border border-[#d8cdb8] space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#0e2c34]">Solusi Cepat via SQL Editor Supabase:</span>
                    <button
                      type="button"
                      onClick={() => {
                        const sql = `INSERT INTO public.customers (slug, couple_names, event_date, owner_id) VALUES ('pernikahan-saya', 'Nama Pasangan', '2026-10-24', '${session.user.id}') ON CONFLICT (slug) DO UPDATE SET owner_id = EXCLUDED.owner_id;`;
                        navigator.clipboard.writeText(sql);
                        setCopiedSql(true);
                        setTimeout(() => setCopiedSql(false), 2000);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                        copiedSql ? 'text-emerald-700' : 'text-[#0f3b47] hover:underline'
                      }`}
                    >
                      {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedSql ? 'SQL Tersalin!' : 'Salin Query SQL'}</span>
                    </button>
                  </div>
                  <pre className="font-mono text-[10px] text-[#0e2c34] bg-[#fffdfa] p-2.5 rounded-xl border border-[#ded4be] overflow-x-auto whitespace-pre-wrap font-semibold">
{`INSERT INTO public.customers (slug, couple_names, event_date, owner_id) 
VALUES ('pernikahan-saya', 'Nama Pasangan', '2026-10-24', '${session.user.id}')
ON CONFLICT (slug) DO UPDATE SET owner_id = EXCLUDED.owner_id;`}
                  </pre>
                </div>
              </>
            )}

            {/* Tombol Aksi */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  checkAdminStatus(session.user.id);
                  fetchCustomers();
                }}
                disabled={customersLoading}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e] shadow-xs transition"
              >
                <RotateCw className={`w-3.5 h-3.5 ${customersLoading ? 'animate-spin' : ''}`} />
                <span>Refresh / Cek Ulang Sekarang</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => navigateToTab('customers')}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 shadow-xs active:scale-[0.98] transition cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5 text-amber-700" />
                  <span>Buka Tab Kelola Undangan (Admin)</span>
                </button>
              )}
            </div>
          </div>
        ) : !selectedCustomer ? (
          <div className="text-center py-20 text-[#5e7d87] text-xs">
            Silakan pilih undangan melalui menu atas.
          </div>
        ) : (
          /* Render Active Tab with Smooth Fade-in Transition */
          <div key={`${activeTab}-${selectedCustomer.id}`} className="animate-in fade-in duration-200">
            {activeTab === 'overview' && (
              <OverviewTab
                key={selectedCustomer.id || selectedCustomer.slug}
                customer={selectedCustomer}
                onSelectTab={navigateToTab}
              />
            )}

            {activeTab === 'guests' && (
              <GuestsTab
                key={selectedCustomer.id || selectedCustomer.slug}
                customer={selectedCustomer}
              />
            )}

            {activeTab === 'links' && (
              <GuestLinksTab
                key={selectedCustomer.id || selectedCustomer.slug}
                customer={selectedCustomer}
                userEmail={session.user.email}
                userId={session.user.id}
                hasQrCheckin={hasQrCheckin}
                hasTableManagement={hasTableManagement}
                hasGuestCategory={hasGuestCategory}
                hasEventFilter={hasEventFilter}
              />
            )}

            {activeTab === 'tables' && (
              <TableManagementTab
                key={selectedCustomer.id || selectedCustomer.slug}
                customer={selectedCustomer}
                userId={session.user.id}
                hasGuestCategory={hasGuestCategory}
              />
            )}

            {activeTab === 'gifts' &&
              (hasGiftConfirm ? (
                <GiftsTab key={selectedCustomer.id || selectedCustomer.slug} customer={selectedCustomer} />
              ) : (
                <div className="text-center py-20 text-[#5e7d87] text-xs">
                  Fitur Wedding Gift belum diaktifkan untuk undangan ini.
                </div>
              ))}

            {activeTab === 'customers' && isAdmin && (
              <CustomerAdminTab
                customers={customers}
                onRefreshCustomers={fetchCustomers}
                currentUserId={session.user.id}
              />
            )}
          </div>
        )}
      </main>

      {/* Floating Toast Notification Container */}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 flex flex-col gap-2 pointer-events-none">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-lg border text-xs font-bold animate-in slide-in-from-bottom duration-200 ${
                toast.type === 'success'
                  ? 'bg-[#0f3b47] text-white border-teal-800'
                  : toast.type === 'error'
                  ? 'bg-rose-900 text-white border-rose-950'
                  : 'bg-[#faf6ee] text-[#0e2c34] border-[#ded4be]'
              }`}
            >
              {toast.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
              {toast.type === 'error' && <XCircle className="w-4 h-4 text-rose-300 shrink-0" />}
              {toast.type === 'info' && <Info className="w-4 h-4 text-teal-700 shrink-0" />}
              <span>{toast.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Footer */}
      <footer className="border-t border-[#e3dac8] py-6 text-center text-xs text-[#6e8b94] bg-[#f5eedf]">
        <div className="flex items-center justify-center gap-2">
          <span className="font-bold text-sm text-[#0f3b47]">joyever</span>
          <span>•</span>
          <span>Panel Kontrol Tamu & Undangan Pernikahan</span>
        </div>
      </footer>

      {/* Supabase Configuration Modal - strictly accessible only by Super Admin */}
      {isSuperAdmin && (
        <ConfigModal
          isOpen={configOpen}
          onClose={() => setConfigOpen(false)}
          onSaved={() => {
            checkSession();
            fetchCustomers();
          }}
        />
      )}
    </div>
  );
}

export default App;
