/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, signOut, onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, getDocs, setDoc, getDoc, QuerySnapshot, DocumentData } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

import { 
  Calendar as CalendarIcon, Clock, User, Phone, Sparkles, Volume2, CheckCircle2, 
  XCircle, Settings, Share2, Plus, Trash2, Edit3, Lock, LogOut, 
  ChevronRight, ArrowLeft, Scissors, Check, MessageSquare, ShieldAlert, Users, Image as ImageIcon, Menu, X, Bell, Megaphone, AlertTriangle, Camera, Home, MapPin
} from 'lucide-react';

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

interface ServiceItem {
  id: string;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  imageUrl: string;
}

interface Appointment {
  id: string;
  clientName: string;
  clientPhone: string;
  serviceIds: string[];
  serviceNames: string;
  totalPrice: number;
  totalDurationMinutes: number;
  date: string;
  time: string;
  status: 'confirmed' | 'cancelled';
  cancelReason?: string;
  createdAt: number;
}

interface ClientProfile {
  id: string;
  name: string;
  phone: string;
  photoUrl: string;
  notes: string;
}

interface StudioSettings {
  studioName: string;
  logoUrl: string;
  studioAddress: string;
  maxMonthsAhead: number;
  maxAppointmentsPerMonth: number;
  reminderDaysBefore: number;
  reminderHoursBefore: number;
  autoRemindersEnabled: boolean; // ON / OFF for automatic vs manual
}

const DEFAULT_SERVICES: ServiceItem[] = [
  {
    id: 's1',
    name: 'Alongamento em Fibra de Vidro',
    description: 'Alongamento resistente com acabamento natural e durabilidade de até 30 dias.',
    price: 120,
    durationMinutes: 120,
    imageUrl: '/src/assets/images/nail_alongamento_fibra_1797186637460.jpg'
  },
  {
    id: 's2',
    name: 'Esmaltação em Gel',
    description: 'Esmaltação impecável com secagem em cabine UV/LED e brilho intenso.',
    price: 65,
    durationMinutes: 60,
    imageUrl: '/src/assets/images/nail_esmaltacao_gel_1797186637395.jpg'
  },
  {
    id: 's3',
    name: 'Nail Art Decorada',
    description: 'Decoração artística personalizada, foils, encapsuladas e desenhos à mão livre.',
    price: 50,
    durationMinutes: 45,
    imageUrl: '/src/assets/images/nail_art_decorada_1797186637495.jpg'
  },
  {
    id: 's4',
    name: 'Spa dos Pés com Pedicure',
    description: 'Esfoliação relaxante, hidratação profunda e cutilagem completa.',
    price: 80,
    durationMinutes: 60,
    imageUrl: '/src/assets/images/nail_spa_pes_1797186638044.jpg'
  }
];

const DEFAULT_SETTINGS: StudioSettings = {
  studioName: 'Studio Elegance',
  logoUrl: '/src/assets/images/nail_alongamento_fibra_1797186637460.jpg',
  studioAddress: 'Av. Paulista, 1000 - São Paulo, SP',
  maxMonthsAhead: 3,
  maxAppointmentsPerMonth: 5,
  reminderDaysBefore: 1,
  reminderHoursBefore: 2,
  autoRemindersEnabled: true
};

export default function App() {
  const [appPortal, setAppPortal] = useState<'client' | 'admin'>('admin');
  const [adminUser, setAdminUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  // PWA Install Prompt state
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(false);

  // Client State
  const [clientStep, setClientStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [clientName, setClientName] = useState(() => localStorage.getItem('studio_client_name') || '');
  const [clientPhone, setClientPhone] = useState(() => localStorage.getItem('studio_client_phone') || '');
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const today = new Date();
    return today.toISOString().split('T')[0];
  });
  const [selectedTime, setSelectedTime] = useState<string>('');

  // Firestore Data State
  const [services, setServices] = useState<ServiceItem[]>(DEFAULT_SERVICES);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [blockedSlots, setBlockedSlots] = useState<any[]>([]);
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_SETTINGS);

  // Desistência / Slot liberado alerta
  const [latestCancellation, setLatestCancellation] = useState<Appointment | null>(null);

  // Cancel Modal state
  const [cancellingAppId, setCancellingAppId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('Imprevisto');

  // Admin tabs & Menu modal state
  const [adminTab, setAdminTab] = useState<'dashboard' | 'share' | 'agenda' | 'all-appointments' | 'services' | 'clients' | 'settings'>('dashboard');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [allAppsSearchQuery, setAllAppsSearchQuery] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const showToast = (msg: string, callback?: () => void) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
      if (callback) callback();
    }, 1500);
  };
  
  // Service modal
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);

  // Client modal
  const [editingClient, setEditingClient] = useState<ClientProfile | null>(null);
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);

  // Auth state listener & URL routing
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user: FirebaseUser | null) => {
      setAdminUser(user);
      setAuthLoading(false);
      
      const params = new URLSearchParams(window.location.search);
      if (params.get('portal') === 'client') {
        setAppPortal('client');
      } else {
        setAppPortal('admin');
      }
    });
    return () => unsubscribe();
  }, []);

  // Firestore real-time listeners (MANICURE database)
  useEffect(() => {
    const unsubServices = onSnapshot(collection(db, 'services'), (snapshot: QuerySnapshot<DocumentData>) => {
      if (snapshot.empty) {
        DEFAULT_SERVICES.forEach(async (s) => {
          await setDoc(doc(db, 'services', s.id), s);
        });
      } else {
        const list: ServiceItem[] = [];
        snapshot.forEach((docSnap: DocumentData) => {
          list.push({ ...docSnap.data() as ServiceItem, id: docSnap.id });
        });
        setServices(list);
      }
    }, (err: Error) => console.error('Error fetching services:', err));

    let previousAppointmentsMap = new Map<string, string>();
    let isInitialFetch = true;

    const unsubAppointments = onSnapshot(collection(db, 'appointments'), (snapshot: QuerySnapshot<DocumentData>) => {
      const list: Appointment[] = [];
      snapshot.forEach((docSnap: DocumentData) => {
        const data = docSnap.data() as Appointment;
        const appObj = { ...data, id: docSnap.id };
        list.push(appObj);

        // Detect new cancellation (desistência)
        if (!isInitialFetch) {
          const prevStatus = previousAppointmentsMap.get(docSnap.id);
          if (prevStatus === 'confirmed' && data.status === 'cancelled') {
            setLatestCancellation(appObj);
            speakText(`Atenção! Houve uma desistência para o dia ${data.date} às ${data.time}.`);
          }
        }
        previousAppointmentsMap.set(docSnap.id, data.status);
      });

      isInitialFetch = false;
      list.sort((a, b) => b.createdAt - a.createdAt);
      setAppointments(list);
    }, (err: Error) => console.error('Error fetching appointments:', err));

    const unsubBlocked = onSnapshot(collection(db, 'blockedSlots'), (snapshot: QuerySnapshot<DocumentData>) => {
      const list: any[] = [];
      snapshot.forEach((docSnap: DocumentData) => {
        list.push({ ...docSnap.data(), id: docSnap.id });
      });
      setBlockedSlots(list);
    }, (err: Error) => console.error('Error fetching blocked slots:', err));

    const unsubClients = onSnapshot(collection(db, 'clients'), (snapshot: QuerySnapshot<DocumentData>) => {
      const list: ClientProfile[] = [];
      snapshot.forEach((docSnap: DocumentData) => {
        list.push({ ...docSnap.data() as ClientProfile, id: docSnap.id });
      });
      setClients(list);
    }, (err: Error) => console.error('Error fetching clients:', err));

    const unsubSettings = onSnapshot(doc(db, 'settings', 'studio'), (docSnap) => {
      if (docSnap.exists()) {
        setSettings({ ...DEFAULT_SETTINGS, ...docSnap.data() } as StudioSettings);
      } else {
        setDoc(doc(db, 'settings', 'studio'), DEFAULT_SETTINGS);
      }
    }, (err: Error) => console.error('Error fetching settings:', err));

    return () => {
      unsubServices();
      unsubAppointments();
      unsubBlocked();
      unsubClients();
      unsubSettings();
    };
  }, []);

  // PWA Install listener
  useEffect(() => {
    const handleBeforeInstall = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setShowInstallBanner(true);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setShowInstallBanner(false);
      }
      setDeferredPrompt(null);
    } else {
      alert('Para instalar o aplicativo no celular, toque no menu do navegador (três pontos) e selecione "Adicionar à Tela Inicial" ou "Instalar Aplicativo".');
    }
  };

  const speakText = (text: string) => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'pt-BR';
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
    }
  };

  const handleSaveClientInfo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim() || !clientPhone.trim()) {
      alert('Por favor, preencha seu Nome e WhatsApp.');
      return;
    }
    localStorage.setItem('studio_client_name', clientName.trim());
    localStorage.setItem('studio_client_phone', clientPhone.trim());
    setClientStep(2);
    speakText('Escolha os procedimentos desejados.');
  };

  const toggleServiceSelection = (serviceId: string) => {
    if (selectedServiceIds.includes(serviceId)) {
      setSelectedServiceIds(selectedServiceIds.filter(id => id !== serviceId));
    } else {
      setSelectedServiceIds([...selectedServiceIds, serviceId]);
    }
  };

  const selectedServicesList = services.filter(s => selectedServiceIds.includes(s.id));
  const totalPrice = selectedServicesList.reduce((acc, s) => acc + s.price, 0);
  const totalDuration = selectedServicesList.reduce((acc, s) => acc + s.durationMinutes, 0);

  const isDateBeyondMaxMonths = (dateStr: string) => {
    const today = new Date();
    const target = new Date(dateStr);
    const maxDate = new Date();
    maxDate.setMonth(today.getMonth() + (settings.maxMonthsAhead || 3));
    return target > maxDate;
  };

  const checkClientMonthlyLimit = () => {
    if (!clientPhone) return false;
    const targetMonth = selectedDate.substring(0, 7);
    const clientAppCount = appointments.filter(a => 
      a.clientPhone.replace(/\D/g, '') === clientPhone.replace(/\D/g, '') &&
      a.date.startsWith(targetMonth) &&
      a.status === 'confirmed'
    ).length;

    return clientAppCount >= (settings.maxAppointmentsPerMonth || 4);
  };

  const generateTimeSlots = () => {
    const slots: string[] = [];
    let currentHour = 9;
    let currentMinute = 0;
    while (currentHour < 18 || (currentHour === 18 && currentMinute === 0)) {
      const timeStr = `${String(currentHour).padStart(2, '0')}:${String(currentMinute).padStart(2, '0')}`;
      if (!(currentHour >= 12 && currentHour < 13)) {
        slots.push(timeStr);
      }
      currentMinute += 30;
      if (currentMinute >= 60) {
        currentMinute = 0;
        currentHour += 1;
      }
    }
    return slots;
  };

  const isTimeSlotUnavailable = (time: string) => {
    const dayBlocked = blockedSlots.some(b => b.date === selectedDate && !b.time);
    if (dayBlocked) return true;

    const specificBlocked = blockedSlots.some(b => b.date === selectedDate && b.time === time);
    if (specificBlocked) return true;

    const [reqHour, reqMin] = time.split(':').map(Number);
    const reqStartMinutes = reqHour * 60 + reqMin;
    const reqEndMinutes = reqStartMinutes + totalDuration;

    for (const app of appointments) {
      if (app.date === selectedDate && app.status === 'confirmed') {
        const [appHour, appMin] = app.time.split(':').map(Number);
        const appStartMinutes = appHour * 60 + appMin;
        const appServices = services.filter(s => app.serviceIds.includes(s.id));
        const appDuration = appServices.reduce((acc, s) => acc + s.durationMinutes, 0) || 60;
        const appEndMinutes = appStartMinutes + appDuration;

        if (reqStartMinutes < appEndMinutes && reqEndMinutes > appStartMinutes) {
          return true;
        }
      }
    }
    return false;
  };

  const handleConfirmBooking = async () => {
    if (!selectedTime) {
      alert('Por favor, selecione um horário.');
      return;
    }

    if (isDateBeyondMaxMonths(selectedDate)) {
      alert(`O studio permite agendamentos com no máximo ${settings.maxMonthsAhead} meses de antecedência.`);
      return;
    }

    if (checkClientMonthlyLimit()) {
      alert(`Você atingiu o limite máximo de ${settings.maxAppointmentsPerMonth} agendamentos permitidos por mês neste studio.`);
      return;
    }

    try {
      const newAppointment: Appointment = {
        id: 'app-' + Date.now(),
        clientName: clientName.trim(),
        clientPhone: clientPhone.trim(),
        serviceIds: selectedServiceIds,
        serviceNames: selectedServicesList.map(s => s.name).join(', '),
        totalPrice,
        totalDurationMinutes: totalDuration,
        date: selectedDate,
        time: selectedTime,
        status: 'confirmed',
        createdAt: Date.now()
      };

      await setDoc(doc(db, 'appointments', newAppointment.id), newAppointment);
      setAppointments(prev => [newAppointment, ...prev]);

      const existingClient = clients.find(c => c.phone.replace(/\D/g, '') === clientPhone.replace(/\D/g, ''));
      if (!existingClient) {
        const newClientProfile: ClientProfile = {
          id: 'client-' + Date.now(),
          name: clientName.trim(),
          phone: clientPhone.trim(),
          photoUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
          notes: 'Cliente cadastrada via agendamento online.'
        };
        await setDoc(doc(db, 'clients', newClientProfile.id), newClientProfile);
      }

      setClientStep(5);
      speakText(`Agendamento confirmado com sucesso para o dia ${selectedDate} às ${selectedTime}.`);
    } catch (err) {
      console.error('Error saving appointment:', err);
      alert('Erro ao salvar agendamento. Verifique sua conexão.');
    }
  };

  const handleCancelAppointment = async (appId: string) => {
    try {
      await updateDoc(doc(db, 'appointments', appId), {
        status: 'cancelled',
        cancelReason
      });
      setCancellingAppId(null);
      speakText('Seu horário foi cancelado e a vaga foi liberada.');
    } catch (err) {
      console.error('Error cancelling appointment:', err);
      alert('Erro ao cancelar agendamento.');
    }
  };

  const handleGoogleLogin = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      setAppPortal('admin');
    } catch (err) {
      console.error('Google login error:', err);
      alert('Erro ao entrar com Google.');
    }
  };

  const clientAppLink = `${window.location.origin}/?portal=client`;

  if (authLoading) {
    return (
      <div className="min-h-screen bg-pink-50 flex items-center justify-center">
        <div className="text-center space-y-3">
          <Sparkles className="w-10 h-10 text-pink-600 animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-700">Carregando {settings.studioName}...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-pink-50/50 pb-20">
      {/* Toast Notification Effect */}
      {toastMessage && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-3 animate-in fade-in slide-in-from-top-4 duration-300 border border-pink-500/35">
          <div className="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
            <Check className="w-4 h-4" />
          </div>
          <span className="text-xs font-bold">{toastMessage}</span>
        </div>
      )}
      {/* PWA Install Banner */}
      {showInstallBanner && (
        <div className="bg-pink-600 text-white px-4 py-3 shadow-md flex items-center justify-between sticky top-0 z-50">
          <div className="flex items-center gap-3">
            <Sparkles className="w-6 h-6 animate-pulse text-pink-200" />
            <div>
              <p className="font-semibold text-sm">Instalar {settings.studioName}</p>
              <p className="text-xs text-pink-100">Adicione à tela inicial do seu celular.</p>
            </div>
          </div>
          <button 
            onClick={handleInstallClick}
            className="bg-white text-pink-600 px-3 py-1.5 rounded-xl font-bold text-xs shadow hover:bg-pink-50 transition"
          >
            Instalar App
          </button>
        </div>
      )}

      {/* Header */}
      <header className="bg-white border-b border-pink-100 sticky top-0 z-40 shadow-xs">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img 
              src={settings.logoUrl} 
              alt="Logo" 
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-2xl object-cover shadow-sm border border-pink-200"
            />
            <div>
              <h1 className="font-bold text-slate-800 text-base leading-tight">{settings.studioName}</h1>
              <p className="text-xs text-pink-600 font-medium">{appPortal === 'client' ? 'Portal da Cliente' : 'Painel da Profissional'}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {appPortal === 'client' && (
              <button 
                onClick={handleInstallClick}
                className="px-3.5 py-2 text-xs font-bold rounded-xl bg-pink-600 hover:bg-pink-700 text-white transition flex items-center gap-1.5 shadow-md shadow-pink-500/20"
                title="Instalar App do Studio na Tela Inicial"
              >
                <Sparkles className="w-4 h-4 text-pink-200" />
                <span>Instalar App</span>
              </button>
            )}

            {appPortal === 'admin' && adminUser && (
              <div className="flex items-center gap-2">
                {adminTab !== 'dashboard' && (
                  <button 
                    onClick={() => setAdminTab('dashboard')}
                    className="px-3.5 py-2.5 rounded-2xl bg-pink-50 hover:bg-pink-100 text-pink-700 font-bold text-xs flex items-center gap-1.5 transition shadow-xs"
                    title="Voltar para a Tela Inicial (Dashboard)"
                  >
                    <Home className="w-4 h-4" />
                    <span className="hidden sm:inline">Início</span>
                  </button>
                )}
                <button 
                  onClick={() => setIsMenuOpen(true)}
                  className="w-11 h-11 rounded-2xl bg-pink-600 hover:bg-pink-700 text-white flex items-center justify-center shadow-md shadow-pink-500/20 transition active:scale-95"
                  title="Abrir Menu de Opções"
                >
                  <Menu className="w-6 h-6" />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ======================================================= */}
      {/* 1. INTERFACE DA CLIENTE                                 */}
      {/* ======================================================= */}
      {appPortal === 'client' && (
        <main className="max-w-xl mx-auto px-4 py-6">
          <div className="flex items-center justify-between mb-6 bg-white p-4 rounded-2xl shadow-xs border border-pink-100">
            {[
              { s: 1, label: 'Identificação' },
              { s: 2, label: 'Serviços' },
              { s: 3, label: 'Data e Hora' },
              { s: 4, label: 'Confirmação' }
            ].map(step => (
              <button 
                key={step.s}
                disabled={step.s > clientStep}
                onClick={() => setClientStep(step.s as any)}
                className={`flex flex-col items-center flex-1 ${clientStep === step.s ? 'text-pink-600 font-bold' : step.s < clientStep ? 'text-emerald-600' : 'text-slate-400'}`}
              >
                <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs mb-1 ${clientStep === step.s ? 'bg-pink-600 text-white shadow-md shadow-pink-500/30' : step.s < clientStep ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                  {step.s < clientStep ? <Check className="w-4 h-4" /> : step.s}
                </div>
                <span className="text-[10px] hidden sm:block">{step.label}</span>
              </button>
            ))}
            <button 
              onClick={() => setClientStep(5)}
              className={`flex flex-col items-center px-2 py-1 rounded-xl text-xs font-semibold ${clientStep === 5 ? 'bg-pink-600 text-white' : 'bg-pink-50 text-pink-700 hover:bg-pink-100'}`}
            >
              <CalendarIcon className="w-4 h-4 mb-0.5" />
              <span className="text-[10px]">Meus Horários</span>
            </button>
          </div>

          {/* STEP 1 */}
          {clientStep === 1 && (
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-pink-100 space-y-6">
              <div className="text-center space-y-2">
                <img src={settings.logoUrl} alt="Logo" referrerPolicy="no-referrer" className="w-16 h-16 rounded-3xl object-cover mx-auto shadow-md border-2 border-pink-200" />
                <h2 className="text-xl font-bold text-slate-800">Agendamento {settings.studioName}</h2>
                <p className="text-xs text-slate-500">Informe seu nome e WhatsApp para iniciar.</p>
              </div>

              <form onSubmit={handleSaveClientInfo} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Seu Nome Completo</label>
                  <input 
                    type="text" 
                    required
                    value={clientName}
                    onChange={e => setClientName(e.target.value)}
                    placeholder="Ex: Ana Paula da Silva"
                    className="w-full px-4 py-3 rounded-2xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-pink-500 text-slate-800 text-sm bg-slate-50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Seu WhatsApp (com DDD)</label>
                  <input 
                    type="tel" 
                    required
                    value={clientPhone}
                    onChange={e => setClientPhone(e.target.value)}
                    placeholder="Ex: (11) 99999-9999"
                    className="w-full px-4 py-3 rounded-2xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-pink-500 text-slate-800 text-sm bg-slate-50"
                  />
                </div>

                <button 
                  type="submit"
                  className="w-full h-12 bg-pink-600 hover:bg-pink-700 text-white font-bold rounded-2xl shadow-lg shadow-pink-600/30 transition flex items-center justify-center gap-2 text-sm"
                >
                  <span>Continuar para Procedimentos</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </form>

              <a 
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(settings.studioAddress)}`}
                target="_blank"
                rel="noreferrer"
                className="w-full py-3 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold rounded-2xl border border-slate-200 transition flex items-center justify-center gap-2 text-xs shadow-xs mt-3"
              >
                <MapPin className="w-4 h-4 text-pink-600" />
                <span>📍 Ver Localização do Studio (GPS)</span>
              </a>
            </div>
          )}

          {/* STEP 2 */}
          {clientStep === 2 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-lg text-slate-800">Escolha o Procedimento</h2>
                  <p className="text-xs text-slate-500">Toque no ícone de som para ouvir os detalhes.</p>
                </div>
                <button 
                  onClick={() => speakText('Escolha um ou mais procedimentos para o seu atendimento.')}
                  className="p-2.5 rounded-2xl bg-pink-100 text-pink-700 hover:bg-pink-200 transition flex items-center gap-1 text-xs font-semibold"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Ouvir Ajuda</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4">
                {services.map(service => {
                  const isSelected = selectedServiceIds.includes(service.id);
                  const speechDesc = `${service.name}, valor ${service.price} reais, duração ${service.durationMinutes} minutos. ${service.description}`;
                  
                  return (
                    <div 
                      key={service.id}
                      className={`bg-white rounded-3xl p-4 border-2 transition flex gap-4 items-center shadow-xs relative overflow-hidden ${isSelected ? 'border-pink-600 bg-pink-50/30 ring-2 ring-pink-500/20' : 'border-slate-100 hover:border-pink-200'}`}
                    >
                      <img 
                        src={service.imageUrl} 
                        alt={service.name}
                        referrerPolicy="no-referrer"
                        className="w-24 h-24 rounded-2xl object-cover shrink-0 shadow-sm"
                      />
                      
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-bold text-slate-800 text-sm line-clamp-1">{service.name}</h3>
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              speakText(speechDesc);
                            }}
                            className="p-2 rounded-xl bg-pink-100 text-pink-700 hover:bg-pink-200 transition shrink-0"
                          >
                            <Volume2 className="w-4 h-4" />
                          </button>
                        </div>
                        <p className="text-xs text-slate-500 line-clamp-2 mt-0.5">{service.description}</p>
                        
                        <div className="flex items-center justify-between mt-3">
                          <span className="font-bold text-pink-600 text-sm">R$ {service.price.toFixed(2)}</span>
                          <span className="text-xs text-slate-400 flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {service.durationMinutes} min
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={() => toggleServiceSelection(service.id)}
                        className={`absolute top-3 right-3 w-6 h-6 rounded-full flex items-center justify-center text-white transition ${isSelected ? 'bg-pink-600 scale-110' : 'bg-slate-200 hover:bg-slate-300'}`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="sticky bottom-4 bg-white/90 backdrop-blur-md p-4 rounded-2xl shadow-lg border border-pink-100 flex items-center justify-between mt-6">
                <div>
                  <p className="text-xs text-slate-500">{selectedServiceIds.length} serviço(s) selecionado(s)</p>
                  <p className="font-bold text-pink-600 text-base">R$ {totalPrice.toFixed(2)} <span className="text-xs text-slate-400 font-normal">({totalDuration} min)</span></p>
                </div>

                <div className="flex gap-2">
                  <button 
                    onClick={() => setClientStep(1)}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50"
                  >
                    Voltar
                  </button>
                  <button 
                    disabled={selectedServiceIds.length === 0}
                    onClick={() => {
                      setClientStep(3);
                      speakText('Escolha a data e o horário para o seu atendimento.');
                    }}
                    className={`px-5 py-2.5 rounded-xl text-white text-xs font-bold shadow-md transition flex items-center gap-1 ${selectedServiceIds.length > 0 ? 'bg-pink-600 hover:bg-pink-700 shadow-pink-600/30' : 'bg-slate-300 cursor-not-allowed'}`}
                  >
                    <span>Avançar</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3 */}
          {clientStep === 3 && (
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-pink-100 space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-lg text-slate-800">Escolha Data e Horário</h2>
                  <p className="text-xs text-slate-500">Limite de antecedência: até {settings.maxMonthsAhead} mês(es).</p>
                </div>
                <button 
                  onClick={() => speakText(`Data selecionada: ${selectedDate}. Toque em um horário disponível.`)}
                  className="p-2 rounded-xl bg-pink-100 text-pink-700 hover:bg-pink-200 transition"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Data do Atendimento</label>
                <input 
                  type="date"
                  min={new Date().toISOString().split('T')[0]}
                  value={selectedDate}
                  onChange={e => {
                    if (isDateBeyondMaxMonths(e.target.value)) {
                      alert(`O studio permite agendamentos com no máximo ${settings.maxMonthsAhead} meses de antecedência.`);
                      return;
                    }
                    setSelectedDate(e.target.value);
                  }}
                  className="w-full px-4 py-3 rounded-2xl border border-slate-200 font-medium text-slate-800 text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-2">Horários Disponíveis ({totalDuration} min)</label>
                <div className="grid grid-cols-3 gap-2.5">
                  {generateTimeSlots().map(time => {
                    const unavailable = isTimeSlotUnavailable(time);
                    const isSelected = selectedTime === time;

                    return (
                      <button
                        key={time}
                        disabled={unavailable}
                        onClick={() => {
                          setSelectedTime(time);
                          speakText(`Horário ${time} selecionado.`);
                        }}
                        className={`py-3 rounded-2xl text-xs font-bold transition flex flex-col items-center justify-center gap-1 ${unavailable ? 'bg-slate-100 text-slate-300 cursor-not-allowed border border-slate-200' : isSelected ? 'bg-pink-600 text-white shadow-md shadow-pink-500/30 ring-2 ring-pink-600' : 'bg-pink-50/50 hover:bg-pink-100 text-pink-700 border border-pink-200'}`}
                      >
                        <Clock className="w-4 h-4" />
                        <span>{time}</span>
                        <span className="text-[9px] font-normal">{unavailable ? 'Ocupado' : 'Disponível'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-between pt-4">
                <button 
                  onClick={() => setClientStep(2)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Voltar</span>
                </button>

                <button 
                  disabled={!selectedTime}
                  onClick={() => {
                    setClientStep(4);
                    speakText(`Confirmação de agendamento para ${clientName}, ${selectedServicesList.map(s => s.name).join(', ')}, dia ${selectedDate} às ${selectedTime}, valor total ${totalPrice} reais.`);
                  }}
                  className={`px-5 py-2.5 rounded-xl text-white text-xs font-bold shadow-md transition flex items-center gap-1 ${selectedTime ? 'bg-pink-600 hover:bg-pink-700 shadow-pink-600/30' : 'bg-slate-300 cursor-not-allowed'}`}
                >
                  <span>Revisar Agendamento</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4 */}
          {clientStep === 4 && (
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-pink-100 space-y-6">
              <div className="text-center space-y-2">
                <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-2xl mx-auto flex items-center justify-center shadow-inner">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h2 className="text-xl font-bold text-slate-800">Resumo do Agendamento</h2>
                <p className="text-xs text-slate-500">Confira os dados antes de confirmar.</p>
              </div>

              <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-3 text-sm">
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="text-slate-500">Cliente:</span>
                  <span className="font-bold text-slate-800">{clientName}</span>
                </div>
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="text-slate-500">WhatsApp:</span>
                  <span className="font-bold text-slate-800">{clientPhone}</span>
                </div>
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="text-slate-500">Data e Hora:</span>
                  <span className="font-bold text-pink-600">{selectedDate} às {selectedTime}</span>
                </div>
                <div className="space-y-1">
                  <span className="text-slate-500 text-xs">Procedimentos:</span>
                  <ul className="list-disc pl-4 text-xs font-semibold text-slate-800 space-y-1">
                    {selectedServicesList.map(s => (
                      <li key={s.id}>{s.name} (R$ {s.price.toFixed(2)} - {s.durationMinutes} min)</li>
                    ))}
                  </ul>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 font-bold text-base text-slate-900">
                  <span>Total Geral:</span>
                  <span className="text-pink-600">R$ {totalPrice.toFixed(2)}</span>
                </div>
              </div>

              <div className="flex gap-2">
                <button 
                  onClick={() => setClientStep(3)}
                  className="flex-1 py-3 rounded-2xl border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50 flex items-center justify-center gap-1"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Voltar</span>
                </button>

                <button 
                  onClick={handleConfirmBooking}
                  className="flex-2 h-12 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl shadow-lg shadow-emerald-600/30 transition flex items-center justify-center gap-2 text-sm"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  <span>CONFIRMAR HORÁRIO</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 5 */}
          {clientStep === 5 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-lg text-slate-800">Meus Horários Agendados</h2>
                  <p className="text-xs text-slate-500">Sincronizado em tempo real com a agenda do studio.</p>
                </div>
                <button 
                  onClick={() => setClientStep(2)}
                  className="px-3 py-2 rounded-xl bg-pink-600 text-white text-xs font-bold shadow-md hover:bg-pink-700"
                >
                  + Novo Agendamento
                </button>
              </div>

              {appointments.filter(a => clientPhone === '' || a.clientPhone === clientPhone).length === 0 ? (
                <div className="bg-white rounded-3xl p-8 text-center space-y-3 border border-pink-100">
                  <CalendarIcon className="w-12 h-12 text-slate-300 mx-auto" />
                  <p className="text-sm font-semibold text-slate-700">Nenhum agendamento encontrado.</p>
                  <button 
                    onClick={() => setClientStep(2)}
                    className="px-4 py-2 bg-pink-600 text-white rounded-xl text-xs font-bold"
                  >
                    Fazer Agendamento Agora
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {appointments
                    .filter(a => clientPhone === '' || a.clientPhone === clientPhone || a.clientName.toLowerCase().includes(clientName.toLowerCase()))
                    .map(app => (
                      <div 
                        key={app.id} 
                        className={`bg-white rounded-3xl p-5 border space-y-3 shadow-xs ${app.status === 'cancelled' ? 'border-red-200 bg-red-50/20 opacity-75' : 'border-pink-100'}`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs px-2.5 py-1 rounded-full bg-pink-100 text-pink-700">
                            {app.date} às {app.time}
                          </span>
                          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${app.status === 'confirmed' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                            {app.status === 'confirmed' ? 'Confirmado' : 'Cancelado'}
                          </span>
                        </div>

                        <div>
                          <p className="font-bold text-slate-800 text-sm">{app.serviceNames}</p>
                          <p className="text-xs text-slate-500">Cliente: {app.clientName} ({app.clientPhone})</p>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                          <span className="font-bold text-slate-800">Total: R$ {app.totalPrice.toFixed(2)}</span>
                          
                          {app.status === 'confirmed' && (
                            <button 
                              onClick={() => {
                                setCancellingAppId(app.id);
                                speakText('Tem certeza que deseja cancelar seu horário?');
                              }}
                              className="text-red-600 font-bold hover:underline flex items-center gap-1"
                            >
                              <XCircle className="w-4 h-4" />
                              <span>Cancelar Horário</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {cancellingAppId && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
              <div className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-xl">
                <div className="text-center space-y-1">
                  <ShieldAlert className="w-10 h-10 text-red-500 mx-auto" />
                  <h3 className="font-bold text-slate-800 text-base">Cancelar Agendamento?</h3>
                  <p className="text-xs text-slate-500">A vaga será liberada instantaneamente.</p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Motivo do Cancelamento</label>
                  <select 
                    value={cancelReason} 
                    onChange={e => setCancelReason(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50 font-medium"
                  >
                    <option value="Imprevisto">Imprevisto Pessoal</option>
                    <option value="Saude">Motivo de Saúde</option>
                    <option value="OutroDia">Marcar em Outro Dia</option>
                  </select>
                </div>

                <div className="flex gap-2 pt-2">
                  <button 
                    onClick={() => setCancellingAppId(null)}
                    className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold"
                  >
                    Voltar
                  </button>
                  <button 
                    onClick={() => handleCancelAppointment(cancellingAppId)}
                    className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow"
                  >
                    Sim, Cancelar
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      )}

      {/* ======================================================= */}
      {/* 2. PAINEL DA PROFISSIONAL                               */}
      {/* ======================================================= */}
      {appPortal === 'admin' && (
        <main className="max-w-4xl mx-auto px-4 py-6">
          {!adminUser ? (
            <div className="max-w-md mx-auto bg-white rounded-3xl p-8 shadow-sm border border-slate-200 space-y-6 text-center">
              <div className="w-16 h-16 bg-slate-900 text-white rounded-2xl mx-auto flex items-center justify-center shadow-lg">
                <Lock className="w-8 h-8" />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-slate-800">Painel da Profissional</h2>
                <p className="text-xs text-slate-500">Faça login com sua conta Google para gerenciar {settings.studioName}.</p>
              </div>

              <button 
                onClick={handleGoogleLogin}
                className="w-full h-12 bg-white hover:bg-slate-50 text-slate-700 font-bold rounded-2xl border border-slate-200 shadow-sm transition flex items-center justify-center gap-3 text-sm"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"/>
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.13 0-5.78-2.11-6.73-4.96H1.15v3.14C3.11 21.36 7.22 24 12 24z"/>
                  <path fill="#FBBC05" d="M5.27 14.24c-.25-.72-.38-1.49-.38-2.24s.13-1.52.38-2.24V6.62H1.15C.42 8.08 0 9.71 0 11.5s.42 3.42 1.15 4.88l4.12-3.14z"/>
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.22 0 3.11 2.64 1.15 6.62l4.12 3.14c.95-2.85 3.6-4.96 6.73-4.96z"/>
                </svg>
                <span>Entrar com Google</span>
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Logged in professional bar */}
              <div className="bg-white rounded-3xl p-4 shadow-xs border border-pink-100 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <img src={settings.logoUrl} alt="Logo" referrerPolicy="no-referrer" className="w-10 h-10 rounded-2xl object-cover border" />
                  <div>
                    <h3 className="font-bold text-slate-800 text-sm">{settings.studioName}</h3>
                    <p className="text-xs text-slate-500">Profissional: {adminUser.displayName || adminUser.email}</p>
                  </div>
                </div>
                <button 
                  onClick={async () => {
                    await signOut(auth);
                  }}
                  className="px-3 py-1.5 bg-red-50 text-red-600 rounded-xl text-xs font-semibold hover:bg-red-100 transition flex items-center gap-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sair</span>
                </button>
              </div>

              {/* MENU EM TELA CHEIA (FULL SCREEN) */}
              {isMenuOpen && (
                <div className="fixed inset-0 bg-white z-50 overflow-y-auto p-6 md:p-12 space-y-8 animate-in fade-in duration-200">
                  <div className="max-w-3xl mx-auto space-y-6">
                    <div className="flex items-center justify-between border-b border-pink-100 pb-4">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-pink-600 text-white flex items-center justify-center shadow-lg shadow-pink-500/30">
                          <Menu className="w-6 h-6" />
                        </div>
                        <div>
                          <h2 className="text-xl font-bold text-slate-800">Menu Principal - {settings.studioName}</h2>
                          <p className="text-xs text-slate-500">Selecione uma opção para gerenciar o seu studio</p>
                        </div>
                      </div>
                      <button 
                        onClick={() => setIsMenuOpen(false)}
                        className="w-12 h-12 rounded-full bg-pink-50 hover:bg-pink-100 text-pink-600 flex items-center justify-center transition font-bold"
                      >
                        <X className="w-6 h-6" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {[
                        { id: 'dashboard', label: '🏠 Tela Inicial (Dashboard)', desc: 'Visão geral e estatísticas principais', icon: Home },
                        { id: 'share', label: '🔗 Compartilhar App com Cliente', desc: 'Envie o link de instalação para suas clientes', icon: Share2 },
                        { id: 'agenda', label: '📅 Agenda Diária', desc: 'Gerencie os horários do dia em tempo real', icon: CalendarIcon },
                        { id: 'all-appointments', label: '📋 Painel de Todos os Atendimentos', desc: 'Histórico completo, filtros e estatísticas gerais', icon: Users },
                        { id: 'services', label: '💅 Gerenciar Procedimentos', desc: 'Cadastre serviços, preços e durações', icon: Scissors },
                        { id: 'clients', label: '👥 Cadastro de Clientes', desc: 'Gerencie clientes, fotos e observações', icon: User },
                        { id: 'settings', label: '⚙️ Configurações & Lembretes', desc: 'Configure WhatsApp, lembretes automáticos e limites', icon: Settings }
                      ].map(item => {
                        const Icon = item.icon;
                        const isActive = adminTab === item.id;
                        return (
                          <button
                            key={item.id}
                            onClick={() => {
                              setAdminTab(item.id as any);
                              setIsMenuOpen(false);
                            }}
                            className={`flex items-start gap-4 p-5 rounded-3xl border text-left transition shadow-xs ${isActive ? 'bg-pink-600 text-white border-pink-600 shadow-pink-500/20' : 'bg-white hover:bg-pink-50/60 border-pink-100 text-slate-800'}`}
                          >
                            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${isActive ? 'bg-white/20 text-white' : 'bg-pink-100 text-pink-700'}`}>
                              <Icon className="w-5 h-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <h3 className="font-bold text-sm">{item.label}</h3>
                              <p className={`text-xs mt-0.5 line-clamp-2 ${isActive ? 'text-pink-100' : 'text-slate-500'}`}>{item.desc}</p>
                            </div>
                            <ChevronRight className={`w-5 h-5 shrink-0 self-center ${isActive ? 'text-white' : 'text-slate-400'}`} />
                          </button>
                        );
                      })}
                    </div>

                    <div className="pt-4 text-center">
                      <button 
                        onClick={() => setIsMenuOpen(false)}
                        className="px-8 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition shadow-xs"
                      >
                        ✕ Fechar Menu em Tela Cheia
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* DESISTÊNCIA / VAGA LIBERADA ALERTA (NOTIFICAÇÃO CHAMATIVA) */}
              {latestCancellation && (
                <div className="bg-gradient-to-r from-red-500 to-rose-600 rounded-3xl p-6 text-white shadow-xl space-y-4 animate-bounce">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center">
                        <Megaphone className="w-7 h-7 text-white animate-pulse" />
                      </div>
                      <div>
                        <h3 className="font-bold text-lg">🚨 ATENÇÃO: Desistência de Vaga!</h3>
                        <p className="text-xs text-red-100">Cliente {latestCancellation.clientName} cancelou o horário de {latestCancellation.date} às {latestCancellation.time}.</p>
                      </div>
                    </div>
                    <button 
                      onClick={() => setLatestCancellation(null)}
                      className="w-8 h-8 rounded-full bg-black/20 hover:bg-black/40 text-white flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="bg-white/10 rounded-2xl p-3 text-xs">
                    <p>Serviço: {latestCancellation.serviceNames}</p>
                    <p>Motivo: {latestCancellation.cancelReason || 'Não informado'}</p>
                  </div>

                  <a 
                    href={`https://wa.me/?text=${encodeURIComponent(`📢 VAGA RELÂMPAGO NO ${settings.studioName.toUpperCase()}!\n\nSurgiu um horário disponível para ${latestCancellation.serviceNames} no dia ${latestCancellation.date} às ${latestCancellation.time}!\n\nQuem quer aproveitar? Entre no app para agendar agora mesmo!`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full h-12 bg-white text-red-600 font-bold rounded-2xl shadow-lg hover:bg-red-50 transition flex items-center justify-center gap-2 text-sm"
                  >
                    <Megaphone className="w-5 h-5 text-red-600" />
                    <span>Divulgar Vaga no WhatsApp para Todas as Clientes</span>
                  </a>
                </div>
              )}

              {/* TAB: DASHBOARD (TELA INICIAL) */}
              {adminTab === 'dashboard' && (
                <div className="space-y-6">
                  <div className="bg-gradient-to-br from-pink-600 to-rose-700 rounded-3xl p-6 md:p-8 text-white shadow-xl space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="space-y-1">
                        <span className="bg-white/20 text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-wider">Painel Principal</span>
                        <h2 className="text-2xl font-black">Olá, {adminUser.displayName || 'Profissional'}!</h2>
                        <p className="text-pink-100 text-xs">Bem-vindo(a) ao painel de gestão do {settings.studioName}.</p>
                      </div>
                      <img src={settings.logoUrl} alt="Logo" referrerPolicy="no-referrer" className="w-16 h-16 rounded-2xl object-cover border-2 border-white/40 shadow-md" />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                      <button 
                        onClick={() => setAdminTab('agenda')}
                        className="bg-white/10 hover:bg-white/25 rounded-2xl p-4 backdrop-blur-xs border border-white/20 text-left transition shadow-xs group cursor-pointer"
                      >
                        <span className="block text-[10px] text-pink-100 uppercase font-semibold group-hover:underline flex items-center justify-between">
                          <span>Atendimentos</span>
                          <span className="opacity-60 text-xs">➔</span>
                        </span>
                        <span className="text-xl font-black mt-1 block">{appointments.length}</span>
                      </button>
                      <button 
                        onClick={() => setAdminTab('clients')}
                        className="bg-white/10 hover:bg-white/25 rounded-2xl p-4 backdrop-blur-xs border border-white/20 text-left transition shadow-xs group cursor-pointer"
                      >
                        <span className="block text-[10px] text-pink-100 uppercase font-semibold group-hover:underline flex items-center justify-between">
                          <span>Clientes</span>
                          <span className="opacity-60 text-xs">➔</span>
                        </span>
                        <span className="text-xl font-black mt-1 block">{clients.length}</span>
                      </button>
                      <button 
                        onClick={() => setAdminTab('services')}
                        className="bg-white/10 hover:bg-white/25 rounded-2xl p-4 backdrop-blur-xs border border-white/20 text-left transition shadow-xs group cursor-pointer"
                      >
                        <span className="block text-[10px] text-pink-100 uppercase font-semibold group-hover:underline flex items-center justify-between">
                          <span>Serviços Ativos</span>
                          <span className="opacity-60 text-xs">➔</span>
                        </span>
                        <span className="text-xl font-black mt-1 block">{services.length}</span>
                      </button>
                      <button 
                        onClick={() => setAdminTab('all-appointments')}
                        className="bg-white/10 hover:bg-white/25 rounded-2xl p-4 backdrop-blur-xs border border-white/20 text-left transition shadow-xs group cursor-pointer"
                      >
                        <span className="block text-[10px] text-pink-100 uppercase font-semibold group-hover:underline flex items-center justify-between">
                          <span>Faturamento</span>
                          <span className="opacity-60 text-xs">➔</span>
                        </span>
                        <span className="text-base font-black mt-1 block">R$ {appointments.filter(a => a.status === 'confirmed').reduce((acc, curr) => acc + curr.totalPrice, 0).toFixed(2)}</span>
                      </button>
                    </div>
                  </div>



                  {/* Recent Appointments Preview */}
                  <div className="bg-white rounded-3xl p-6 shadow-sm border border-pink-100 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-slate-800 text-sm">Últimos Agendamentos</h3>
                      <button onClick={() => setAdminTab('agenda')} className="text-xs font-bold text-pink-600 hover:underline">Ver Todos</button>
                    </div>

                    <div className="space-y-2.5">
                      {appointments.slice(0, 5).map(app => (
                        <div key={app.id} className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-100 text-xs">
                          <div>
                            <span className="font-bold text-slate-800">{app.clientName}</span>
                            <p className="text-slate-500 text-[11px]">{app.serviceNames} • {app.date} às {app.time}</p>
                          </div>
                          <span className={`font-bold px-2.5 py-1 rounded-full text-[10px] ${app.status === 'confirmed' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                            {app.status === 'confirmed' ? 'Confirmado' : 'Cancelado'}
                          </span>
                        </div>
                      ))}
                      {appointments.length === 0 && (
                        <p className="text-xs text-slate-400 text-center py-4">Nenhum agendamento registrado ainda.</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 1: SHARE / LINK GENERATOR FOR CLIENTS */}
              {adminTab === 'share' && (
                <div className="bg-white rounded-3xl p-6 shadow-sm border border-pink-100 space-y-6">
                  <div className="space-y-2">
                    <h2 className="font-bold text-lg text-slate-800">Enviar Link do App para a Cliente</h2>
                    <p className="text-xs text-slate-500">Toque no botão abaixo para copiar o link ou enviar diretamente no WhatsApp da sua cliente para ela instalar o app na tela inicial do celular.</p>
                  </div>



                  <div className="space-y-2">
                    <h3 className="font-bold text-sm text-slate-800">Mensagem Pronta para WhatsApp</h3>
                    <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 text-xs text-slate-700 font-medium leading-relaxed">
                      💅 Olá! Agora o {settings.studioName} tem um aplicativo exclusivo de agendamento. Toque no link abaixo para agendar seu horário com facilidade e instalar o app no seu celular:<br/><br/>
                      {clientAppLink}
                    </div>
                    <a 
                      href={`https://wa.me/?text=${encodeURIComponent(`💅 Olá! Venha conhecer o novo app do ${settings.studioName} e agende seu horário com facilidade:\n\n${clientAppLink}`)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full h-12 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl shadow-lg transition flex items-center justify-center gap-2 text-sm"
                    >
                      <Share2 className="w-5 h-5" />
                      <span>Enviar Link no WhatsApp da Cliente</span>
                    </a>
                  </div>
                </div>
               )}

               {/* TAB: ALL APPOINTMENTS PANEL */}
               {adminTab === 'all-appointments' && (
                 <div className="space-y-6">
                   <div className="bg-white rounded-3xl p-6 shadow-sm border border-pink-100 space-y-4">
                     <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                       <div>
                         <h2 className="font-bold text-lg text-slate-800">Painel de Todos os Atendimentos</h2>
                         <p className="text-xs text-slate-500">Histórico completo e estatísticas de todos os agendamentos registrados no banco MANICURE.</p>
                       </div>
                       <div className="flex gap-2">
                         <div className="bg-pink-50 border border-pink-200 rounded-2xl px-4 py-2 text-center">
                           <span className="block text-[10px] uppercase font-bold text-pink-600">Total</span>
                           <span className="text-base font-extrabold text-slate-800">{appointments.length}</span>
                         </div>
                         <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-2 text-center">
                           <span className="block text-[10px] uppercase font-bold text-emerald-600">Faturamento</span>
                           <span className="text-base font-extrabold text-slate-800">R$ {appointments.filter(a => a.status === 'confirmed').reduce((acc, curr) => acc + curr.totalPrice, 0).toFixed(2)}</span>
                         </div>
                       </div>
                     </div>

                     <div className="flex gap-2 pt-2">
                       <input 
                         type="text" 
                         placeholder="Pesquisar por cliente, telefone ou serviço..."
                         value={allAppsSearchQuery}
                         onChange={e => setAllAppsSearchQuery(e.target.value)}
                         className="w-full px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium"
                       />
                     </div>
                   </div>

                   <div className="space-y-3">
                     {appointments
                       .filter(app => {
                         const q = allAppsSearchQuery.toLowerCase();
                         return !q || app.clientName.toLowerCase().includes(q) || app.clientPhone.includes(q) || app.serviceNames.toLowerCase().includes(q) || app.date.includes(q);
                       })
                       .sort((a, b) => b.createdAt - a.createdAt)
                       .map(app => {
                         const reminderMsg = `Olá ${app.clientName}! Passando para lembrar do seu agendamento de ${app.serviceNames} no ${settings.studioName} para o dia ${app.date} às ${app.time}.`;
                         const reminderWhatsappUrl = `https://wa.me/55${app.clientPhone.replace(/\D/g, '')}?text=${encodeURIComponent(reminderMsg)}`;
                         const chatUrl = `https://wa.me/55${app.clientPhone.replace(/\D/g, '')}?text=${encodeURIComponent(`Olá ${app.clientName}, sobre seu agendamento no ${settings.studioName}.`)}`;

                         return (
                           <div key={app.id} className="bg-white rounded-3xl p-5 border border-pink-100 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                             <div className="space-y-1">
                               <div className="flex items-center gap-2">
                                 <span className="font-bold text-xs px-2.5 py-1 rounded-full bg-pink-100 text-pink-700">
                                   📅 {app.date} às {app.time}
                                 </span>
                                 <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${app.status === 'confirmed' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                                   {app.status === 'confirmed' ? 'Confirmado' : 'Cancelado'}
                                 </span>
                               </div>
                               <h3 className="font-bold text-slate-800 text-sm">{app.clientName} - {app.serviceNames}</h3>
                               <p className="text-xs text-slate-500">Tel: {app.clientPhone} • Duração: {app.totalDurationMinutes} min • Criado em: {new Date(app.createdAt).toLocaleDateString()}</p>
                               {app.cancelReason && <p className="text-[11px] text-red-600 font-medium">Motivo do cancelamento: {app.cancelReason}</p>}
                             </div>

                             <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap">
                               <span className="font-bold text-pink-600 text-sm mr-2">R$ {app.totalPrice.toFixed(2)}</span>
                               
                               <a 
                                 href={reminderWhatsappUrl} 
                                 target="_blank" 
                                 rel="noreferrer"
                                 className="px-3 py-2 bg-pink-100 hover:bg-pink-200 text-pink-700 rounded-xl text-xs font-bold shadow transition flex items-center gap-1"
                               >
                                 <Bell className="w-3.5 h-3.5" />
                                 <span>Lembrete</span>
                               </a>

                               <a 
                                 href={chatUrl} 
                                 target="_blank" 
                                 rel="noreferrer"
                                 className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow transition flex items-center gap-1.5"
                               >
                                 <MessageSquare className="w-4 h-4" />
                                 <span>WhatsApp</span>
                               </a>

                               {app.status === 'confirmed' && (
                                 <button 
                                   onClick={async () => {
                                     if (confirm(`Cancelar horário de ${app.clientName}?`)) {
                                       await updateDoc(doc(db, 'appointments', app.id), { status: 'cancelled', cancelReason: 'Cancelado pela Profissional no Painel Geral' });
                                     }
                                   }}
                                   className="p-2 bg-red-100 text-red-700 hover:bg-red-200 rounded-xl text-xs font-bold"
                                   title="Cancelar agendamento"
                                 >
                                   <Trash2 className="w-4 h-4" />
                                 </button>
                               )}
                             </div>
                           </div>
                         );
                       })}
                   </div>
                 </div>
               )}

              {/* TAB 2: AGENDA */}
              {adminTab === 'agenda' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between bg-white p-4 rounded-2xl shadow-xs border border-pink-100">
                    <div>
                      <h2 className="font-bold text-base text-slate-800">Agenda MANICURE (Tempo Real)</h2>
                      <p className="text-xs text-slate-500">Total de agendamentos: {appointments.length} (Modo Lembrete: {settings.autoRemindersEnabled ? 'Automático' : 'Manual'})</p>
                    </div>
                    <button 
                      onClick={async () => {
                        const dateToBlock = prompt('Digite a data para bloquear o dia inteiro (AAAA-MM-DD):', new Date().toISOString().split('T')[0]);
                        if (dateToBlock) {
                          await addDoc(collection(db, 'blockedSlots'), { date: dateToBlock, reason: 'Folga/Feriado' });
                          alert(`Dia ${dateToBlock} bloqueado no banco MANICURE!`);
                        }
                      }}
                      className="px-3 py-2 bg-red-100 text-red-700 hover:bg-red-200 rounded-xl text-xs font-bold transition"
                    >
                      🚫 Bloquear Dia Inteiro
                    </button>
                  </div>

                  <div className="space-y-3">
                    {appointments.map(app => {
                      const reminderMsg = `Olá ${app.clientName}! Passando para lembrar do seu agendamento de ${app.serviceNames} no ${settings.studioName} para o dia ${app.date} às ${app.time}. Estamos te esperando!`;
                      const reminderWhatsappUrl = `https://wa.me/55${app.clientPhone.replace(/\D/g, '')}?text=${encodeURIComponent(reminderMsg)}`;
                      const chatUrl = `https://wa.me/55${app.clientPhone.replace(/\D/g, '')}?text=${encodeURIComponent(`Olá ${app.clientName}, sobre seu agendamento no ${settings.studioName}.`)}`;

                      return (
                        <div key={app.id} className="bg-white rounded-3xl p-5 border border-pink-100 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-xs px-2.5 py-1 rounded-full bg-pink-100 text-pink-700">
                                {app.date} às {app.time}
                              </span>
                              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${app.status === 'confirmed' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                                {app.status === 'confirmed' ? 'Confirmado' : 'Cancelado'}
                              </span>
                            </div>
                            <h3 className="font-bold text-slate-800 text-sm">{app.clientName} - {app.serviceNames}</h3>
                            <p className="text-xs text-slate-500">Tel: {app.clientPhone} • Duração: {app.totalDurationMinutes} min</p>
                          </div>

                          <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap">
                            <span className="font-bold text-pink-600 text-sm mr-2">R$ {app.totalPrice.toFixed(2)}</span>
                            
                            <a 
                              href={reminderWhatsappUrl} 
                              target="_blank" 
                              rel="noreferrer"
                              className={`px-3 py-2 rounded-xl text-xs font-bold shadow transition flex items-center gap-1 ${settings.autoRemindersEnabled ? 'bg-pink-100 hover:bg-pink-200 text-pink-700' : 'bg-amber-100 hover:bg-amber-200 text-amber-800'}`}
                              title={`Lembrete (${settings.autoRemindersEnabled ? 'Automático Ligado' : 'Modo Manual'})`}
                            >
                              <Bell className="w-3.5 h-3.5" />
                              <span>{settings.autoRemindersEnabled ? 'Lembrete Auto' : 'Lembrete Manual'}</span>
                            </a>

                            <a 
                              href={chatUrl} 
                              target="_blank" 
                              rel="noreferrer"
                              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow transition flex items-center gap-1.5"
                            >
                              <MessageSquare className="w-4 h-4" />
                              <span>WhatsApp</span>
                            </a>
                            {app.status === 'confirmed' && (
                              <button 
                                onClick={async () => {
                                  if (confirm(`Cancelar horário de ${app.clientName}?`)) {
                                    await updateDoc(doc(db, 'appointments', app.id), { status: 'cancelled', cancelReason: 'Cancelado pela Profissional' });
                                  }
                                }}
                                className="p-2 bg-red-100 text-red-700 hover:bg-red-200 rounded-xl text-xs font-bold"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 3: PROCEDIMENTOS */}
              {adminTab === 'services' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between bg-white p-4 rounded-2xl shadow-xs border border-pink-100">
                    <div>
                      <h2 className="font-bold text-base text-slate-800">Gerenciar Procedimentos (MANICURE)</h2>
                      <p className="text-xs text-slate-500">Serviços salvos em tempo real no Firestore.</p>
                    </div>
                    <button 
                      onClick={() => {
                        setEditingService({ id: 's-' + Date.now(), name: '', description: '', price: 50, durationMinutes: 60, imageUrl: '/src/assets/images/nail_alongamento_fibra_1797186637460.jpg' });
                        setIsServiceModalOpen(true);
                      }}
                      className="px-3.5 py-2 bg-pink-600 hover:bg-pink-700 text-white rounded-xl text-xs font-bold shadow flex items-center gap-1"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Novo Serviço</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {services.map(s => (
                      <div key={s.id} className="bg-white rounded-3xl p-4 border border-pink-100 shadow-xs flex gap-3 items-center">
                        <img src={s.imageUrl} alt={s.name} referrerPolicy="no-referrer" className="w-20 h-20 rounded-2xl object-cover shrink-0" />
                        <div className="flex-1 min-w-0">
                          <h3 className="font-bold text-slate-800 text-sm truncate">{s.name}</h3>
                          <p className="text-xs text-slate-500 line-clamp-1">{s.description}</p>
                          <p className="font-bold text-pink-600 text-xs mt-1">R$ {s.price.toFixed(2)} • {s.durationMinutes} min</p>
                          
                          <div className="flex gap-2 mt-2">
                            <button 
                              onClick={() => {
                                setEditingService(s);
                                setIsServiceModalOpen(true);
                              }}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-semibold flex items-center gap-1"
                            >
                              <Edit3 className="w-3 h-3" /> Editar
                            </button>
                            <button 
                              onClick={async () => {
                                if (confirm(`Excluir ${s.name}?`)) {
                                  await deleteDoc(doc(db, 'services', s.id));
                                }
                              }}
                              className="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-[10px] font-semibold flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" /> Excluir
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {isServiceModalOpen && editingService && (
                    <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
                      <div className="bg-white rounded-3xl p-6 max-w-md w-full space-y-4 shadow-xl">
                        <h3 className="font-bold text-slate-800 text-base">{editingService.name ? 'Editar Serviço' : 'Novo Serviço'}</h3>
                        
                        <div className="space-y-3 text-xs">
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Nome</label>
                            <input 
                              type="text" 
                              value={editingService.name}
                              onChange={e => setEditingService({ ...editingService, name: e.target.value })}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium"
                            />
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Foto do Procedimento</label>
                            <div className="flex items-center gap-3 mb-2">
                              <img 
                                src={editingService.imageUrl || 'https://images.unsplash.com/photo-1632345031435-877ff6c20e2e?auto=format&fit=crop&w=300&q=80'} 
                                alt="Preview" 
                                referrerPolicy="no-referrer"
                                className="w-14 h-14 rounded-2xl object-cover border shadow-xs shrink-0"
                              />
                              <div className="flex flex-col gap-1.5 w-full">
                                <div className="flex gap-2">
                                  <label className="flex-1 cursor-pointer bg-pink-600 hover:bg-pink-700 text-white py-2 px-3 rounded-xl font-bold text-center transition flex items-center justify-center gap-1.5 text-xs shadow-xs">
                                    <Camera className="w-4 h-4" />
                                    <span>Tirar Foto</span>
                                    <input 
                                      type="file" 
                                      accept="image/*" 
                                      capture="environment"
                                      className="hidden" 
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) {
                                          const reader = new FileReader();
                                          reader.onloadend = () => {
                                            setEditingService({ ...editingService, imageUrl: reader.result as string });
                                          };
                                          reader.readAsDataURL(file);
                                        }
                                      }}
                                    />
                                  </label>
                                  <label className="flex-1 cursor-pointer bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 px-3 rounded-xl font-bold text-center transition flex items-center justify-center gap-1.5 text-xs shadow-xs">
                                    <ImageIcon className="w-4 h-4 text-pink-600" />
                                    <span>Galeria</span>
                                    <input 
                                      type="file" 
                                      accept="image/*" 
                                      className="hidden" 
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) {
                                          const reader = new FileReader();
                                          reader.onloadend = () => {
                                            setEditingService({ ...editingService, imageUrl: reader.result as string });
                                          };
                                          reader.readAsDataURL(file);
                                        }
                                      }}
                                    />
                                  </label>
                                </div>
                                <input 
                                  type="text" 
                                  value={editingService.imageUrl}
                                  onChange={e => setEditingService({ ...editingService, imageUrl: e.target.value })}
                                  placeholder="Ou cole a URL da imagem..."
                                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-600"
                                />
                              </div>
                            </div>
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Descrição</label>
                            <textarea 
                              value={editingService.description}
                              onChange={e => setEditingService({ ...editingService, description: e.target.value })}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium h-20"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">Preço (R$)</label>
                              <input 
                                type="number" 
                                value={editingService.price}
                                onChange={e => setEditingService({ ...editingService, price: Number(e.target.value) })}
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium"
                              />
                            </div>
                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">Duração (min)</label>
                              <input 
                                type="number" 
                                value={editingService.durationMinutes}
                                onChange={e => setEditingService({ ...editingService, durationMinutes: Number(e.target.value) })}
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex gap-2 pt-2">
                          <button 
                            onClick={() => setIsServiceModalOpen(false)}
                            className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold"
                          >
                            Cancelar
                          </button>
                          <button 
                            onClick={async () => {
                              if (!editingService.name.trim()) return;
                              await setDoc(doc(db, 'services', editingService.id), editingService);
                              alert('✨ Procedimento salvo com sucesso!');
                              setIsServiceModalOpen(false);
                            }}
                            className="flex-1 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold shadow"
                          >
                            Salvar no Firestore
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: CLIENTS MANAGEMENT */}
              {adminTab === 'clients' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between bg-white p-4 rounded-2xl shadow-xs border border-pink-100">
                    <div>
                      <h2 className="font-bold text-base text-slate-800">Cadastro de Clientes com Fotos</h2>
                      <p className="text-xs text-slate-500">Gerencie o perfil e histórico de suas clientes.</p>
                    </div>
                    <button 
                      onClick={() => {
                        setEditingClient({ id: 'client-' + Date.now(), name: '', phone: '', photoUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80', notes: '' });
                        setIsClientModalOpen(true);
                      }}
                      className="px-3.5 py-2 bg-pink-600 hover:bg-pink-700 text-white rounded-xl text-xs font-bold shadow flex items-center gap-1"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Nova Cliente</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {clients.map(client => (
                      <div key={client.id} className="bg-white rounded-3xl p-4 border border-pink-100 shadow-xs flex gap-3 items-center">
                        <img src={client.photoUrl} alt={client.name} referrerPolicy="no-referrer" className="w-16 h-16 rounded-2xl object-cover shrink-0 border" />
                        <div className="flex-1 min-w-0">
                          <h3 className="font-bold text-slate-800 text-sm truncate">{client.name}</h3>
                          <p className="text-xs text-slate-500">Tel: {client.phone}</p>
                          <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">{client.notes || 'Sem observações'}</p>
                          
                          <div className="flex gap-2 mt-2">
                            <button 
                              onClick={() => {
                                setEditingClient(client);
                                setIsClientModalOpen(true);
                              }}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-semibold flex items-center gap-1"
                            >
                              <Edit3 className="w-3 h-3" /> Editar
                            </button>
                            <button 
                              onClick={async () => {
                                if (confirm(`Excluir cliente ${client.name}?`)) {
                                  await deleteDoc(doc(db, 'clients', client.id));
                                }
                              }}
                              className="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-[10px] font-semibold flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" /> Excluir
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {isClientModalOpen && editingClient && (
                    <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
                      <div className="bg-white rounded-3xl p-6 max-w-md w-full space-y-4 shadow-xl">
                        <h3 className="font-bold text-slate-800 text-base">{editingClient.name ? 'Editar Cliente' : 'Nova Cliente'}</h3>
                        
                        <div className="space-y-3 text-xs">
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Nome Completo</label>
                            <input 
                              type="text" 
                              value={editingClient.name}
                              onChange={e => setEditingClient({ ...editingClient, name: e.target.value })}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium"
                            />
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">WhatsApp</label>
                            <input 
                              type="text" 
                              value={editingClient.phone}
                              onChange={e => setEditingClient({ ...editingClient, phone: e.target.value })}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium"
                            />
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Foto da Cliente</label>
                            <div className="flex items-center gap-3 mb-2">
                              <img 
                                src={editingClient.photoUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80'} 
                                alt="Preview" 
                                referrerPolicy="no-referrer"
                                className="w-14 h-14 rounded-2xl object-cover border shadow-xs shrink-0"
                              />
                              <div className="flex flex-col gap-1.5 w-full">
                                <div className="flex gap-2">
                                  <label className="flex-1 cursor-pointer bg-pink-600 hover:bg-pink-700 text-white py-2 px-3 rounded-xl font-bold text-center transition flex items-center justify-center gap-1.5 text-xs shadow-xs">
                                    <Camera className="w-4 h-4" />
                                    <span>Tirar Foto</span>
                                    <input 
                                      type="file" 
                                      accept="image/*" 
                                      capture="environment"
                                      className="hidden" 
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) {
                                          const reader = new FileReader();
                                          reader.onloadend = () => {
                                            setEditingClient({ ...editingClient, photoUrl: reader.result as string });
                                          };
                                          reader.readAsDataURL(file);
                                        }
                                      }}
                                    />
                                  </label>
                                  <label className="flex-1 cursor-pointer bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 px-3 rounded-xl font-bold text-center transition flex items-center justify-center gap-1.5 text-xs shadow-xs">
                                    <ImageIcon className="w-4 h-4 text-pink-600" />
                                    <span>Galeria</span>
                                    <input 
                                      type="file" 
                                      accept="image/*" 
                                      className="hidden" 
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) {
                                          const reader = new FileReader();
                                          reader.onloadend = () => {
                                            setEditingClient({ ...editingClient, photoUrl: reader.result as string });
                                          };
                                          reader.readAsDataURL(file);
                                        }
                                      }}
                                    />
                                  </label>
                                </div>
                                <input 
                                  type="text" 
                                  value={editingClient.photoUrl}
                                  onChange={e => setEditingClient({ ...editingClient, photoUrl: e.target.value })}
                                  placeholder="Ou cole a URL da imagem..."
                                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-600"
                                />
                              </div>
                            </div>
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Observações / Preferências</label>
                            <textarea 
                              value={editingClient.notes}
                              onChange={e => setEditingClient({ ...editingClient, notes: e.target.value })}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium h-20"
                            />
                          </div>
                        </div>

                        <div className="flex gap-2 pt-2">
                          <button 
                            onClick={() => setIsClientModalOpen(false)}
                            className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold"
                          >
                            Cancelar
                          </button>
                          <button 
                            onClick={async () => {
                              if (!editingClient.name.trim()) return;
                              await setDoc(doc(db, 'clients', editingClient.id), editingClient);
                              alert('✨ Cliente salva com sucesso!');
                              setIsClientModalOpen(false);
                            }}
                            className="flex-1 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold shadow"
                          >
                            Salvar Cliente
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 5: SETTINGS & REMINDERS (AUTO / MANUAL TOGGLE) */}
              {adminTab === 'settings' && (
                <div className="bg-white rounded-3xl p-6 shadow-sm border border-pink-100 space-y-6">
                  <div className="space-y-2">
                    <h2 className="font-bold text-lg text-slate-800">Configurações, Limites e Lembretes</h2>
                    <p className="text-xs text-slate-500">Personalize o nome, logo, regras de antecedência e o modo de envio de lembretes.</p>
                  </div>

                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    await setDoc(doc(db, 'settings', 'studio'), settings);
                    alert('✨ Configurações salvas com sucesso!');
                    setAdminTab('dashboard');
                  }} className="space-y-4 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Nome do Local de Trabalho (Studio)</label>
                      <input 
                        type="text" 
                        value={settings.studioName}
                        onChange={e => setSettings({ ...settings, studioName: e.target.value })}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-medium text-sm"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Endereço do Studio (Localização GPS)</label>
                      <input 
                        type="text" 
                        value={settings.studioAddress}
                        onChange={e => setSettings({ ...settings, studioAddress: e.target.value })}
                        placeholder="Ex: Av. Paulista, 1000 - São Paulo, SP"
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-medium text-sm"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Logo do Studio</label>
                      <div className="flex items-center gap-3 mb-2">
                        <img 
                          src={settings.logoUrl || 'https://images.unsplash.com/photo-1632345031435-877ff6c20e2e?auto=format&fit=crop&w=300&q=80'} 
                          alt="Logo Preview" 
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-2xl object-cover border shadow-xs shrink-0"
                        />
                        <div className="flex flex-col gap-1.5 w-full">
                          <div className="flex gap-2">
                            <label className="flex-1 cursor-pointer bg-pink-600 hover:bg-pink-700 text-white py-2 px-3 rounded-xl font-bold text-center transition flex items-center justify-center gap-1.5 text-xs shadow-xs">
                              <Camera className="w-4 h-4" />
                              <span>Tirar Foto</span>
                              <input 
                                type="file" 
                                accept="image/*" 
                                capture="environment"
                                className="hidden" 
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    const reader = new FileReader();
                                    reader.onloadend = () => {
                                      setSettings({ ...settings, logoUrl: reader.result as string });
                                    };
                                    reader.readAsDataURL(file);
                                  }
                                }}
                              />
                            </label>
                            <label className="flex-1 cursor-pointer bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 px-3 rounded-xl font-bold text-center transition flex items-center justify-center gap-1.5 text-xs shadow-xs">
                              <ImageIcon className="w-4 h-4 text-pink-600" />
                              <span>Galeria</span>
                              <input 
                                type="file" 
                                accept="image/*" 
                                className="hidden" 
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    const reader = new FileReader();
                                    reader.onloadend = () => {
                                      setSettings({ ...settings, logoUrl: reader.result as string });
                                    };
                                    reader.readAsDataURL(file);
                                  }
                                }}
                              />
                            </label>
                          </div>
                          <input 
                            type="text" 
                            value={settings.logoUrl}
                            onChange={e => setSettings({ ...settings, logoUrl: e.target.value })}
                            placeholder="Ou cole a URL da imagem..."
                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-600"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Máximo de Meses Adiantados para Agendar</label>
                        <select 
                          value={settings.maxMonthsAhead}
                          onChange={e => setSettings({ ...settings, maxMonthsAhead: Number(e.target.value) })}
                          className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-medium text-sm"
                        >
                          <option value={1}>1 Mês Adiantado</option>
                          <option value={2}>2 Meses Adiantados</option>
                          <option value={3}>3 Meses Adiantados</option>
                          <option value={6}>6 Meses Adiantados</option>
                          <option value={12}>1 Ano Adiantado</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Limite de Agendamentos por Mês</label>
                        <select 
                          value={settings.maxAppointmentsPerMonth}
                          onChange={e => setSettings({ ...settings, maxAppointmentsPerMonth: Number(e.target.value) })}
                          className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-medium text-sm"
                        >
                          <option value={1}>1 por Mês</option>
                          <option value={2}>2 por Mês</option>
                          <option value={4}>4 por Mês</option>
                          <option value={5}>5 por Mês</option>
                          <option value={10}>10 por Mês</option>
                        </select>
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-sm text-slate-800 flex items-center gap-1.5">
                          <Bell className="w-4 h-4 text-pink-600" />
                          <span>Lembretes por WhatsApp</span>
                        </h3>
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input 
                            type="checkbox" 
                            checked={settings.autoRemindersEnabled}
                            onChange={e => setSettings({ ...settings, autoRemindersEnabled: e.target.checked })}
                            className="sr-only peer"
                          />
                          <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-pink-600"></div>
                          <span className="ml-2 text-xs font-bold text-slate-700">{settings.autoRemindersEnabled ? 'Automático' : 'Manual'}</span>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Lembrete: Dias Antes</label>
                          <select 
                            value={settings.reminderDaysBefore}
                            onChange={e => setSettings({ ...settings, reminderDaysBefore: Number(e.target.value) })}
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-medium text-sm"
                          >
                            <option value={0}>No mesmo dia</option>
                            <option value={1}>1 Dia Antes</option>
                            <option value={2}>2 Dias Antes</option>
                            <option value={3}>3 Dias Antes</option>
                          </select>
                        </div>

                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Lembrete: Horas Antes</label>
                          <select 
                            value={settings.reminderHoursBefore}
                            onChange={e => setSettings({ ...settings, reminderHoursBefore: Number(e.target.value) })}
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-medium text-sm"
                          >
                            <option value={1}>1 Hora Antes</option>
                            <option value={2}>2 Horas Antes</option>
                            <option value={4}>4 Horas Antes</option>
                            <option value={12}>12 Horas Antes</option>
                            <option value={24}>24 Horas Antes</option>
                          </select>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-400">Quando configurado como <b>Automático</b>, o sistema dispara lembretes via API/WhatsApp. Como <b>Manual</b>, você dispara clicando no botão de lembrete na agenda.</p>
                    </div>

                    <button type="submit" className="w-full py-3 bg-pink-600 hover:bg-pink-700 text-white font-bold rounded-xl shadow text-sm">
                      Salvar Alterações
                    </button>
                  </form>

                  <div className="pt-4 border-t border-slate-100">
                    <button 
                      onClick={async () => {
                        await signOut(auth);
                      }}
                      className="px-4 py-2.5 bg-red-100 hover:bg-red-200 text-red-700 rounded-xl text-xs font-bold flex items-center gap-2"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sair da Conta Google</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      )}

      {/* Floating Bottom-Right Back Button */}
      {appPortal === 'admin' && adminUser && adminTab !== 'dashboard' && (
        <button 
          onClick={() => setAdminTab('dashboard')}
          className="fixed bottom-6 right-6 z-40 bg-white hover:bg-pink-50 text-slate-700 hover:text-pink-600 px-4.5 py-3 rounded-2xl shadow-2xl border border-pink-200 backdrop-blur-md transition flex items-center gap-2 text-xs font-bold active:scale-95 group"
          title="Voltar para a tela inicial"
        >
          <ArrowLeft className="w-4 h-4 text-pink-600 group-hover:-translate-x-0.5 transition-transform" />
          <span>Voltar</span>
        </button>
      )}

      {appPortal === 'client' && clientStep > 1 && clientStep < 5 && (
        <button 
          onClick={() => setClientStep(s => (s - 1) as any)}
          className="fixed bottom-6 right-6 z-40 bg-white hover:bg-pink-50 text-slate-700 hover:text-pink-600 px-4.5 py-3 rounded-2xl shadow-2xl border border-pink-200 backdrop-blur-md transition flex items-center gap-2 text-xs font-bold active:scale-95 group"
          title="Voltar para a etapa anterior"
        >
          <ArrowLeft className="w-4 h-4 text-pink-600 group-hover:-translate-x-0.5 transition-transform" />
          <span>Voltar</span>
        </button>
      )}
    </div>
  );
}
