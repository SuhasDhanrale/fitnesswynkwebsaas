'use client';

import React, { createContext, useContext, useReducer, ReactNode, useEffect } from 'react';
import { GymSettings } from '../types';
import { fetchGymSettings } from '../lib/queries';
import { useAuth } from './AuthContext';

// AppContext now only manages Settings (small, rarely changes)
// All member/payment/attendance/expense data is handled by React Query hooks

export interface AppState {
  settings: GymSettings;
  isLoading: boolean;
}

export type AppAction =
  | { type: 'SET_SETTINGS'; payload: GymSettings }
  | { type: 'UPDATE_SETTINGS'; payload: Partial<GymSettings> }
  | { type: 'RESET_SETTINGS' };

const initialState: AppState = {
  settings: {
    gymName: 'FitnessWynk Gym',
    upiId: '',
    qrCodeUrl: '',
    availablePlans: [],
    batches: [],
    durations: [],
    enableSmartEntry: false,
  },
  isLoading: true,
};

function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_SETTINGS':
      return { ...state, settings: action.payload, isLoading: false };
    case 'UPDATE_SETTINGS':
      return { ...state, settings: { ...state.settings, ...action.payload } };
    // Logging out must drop the gym's UPI ID and pricing from memory, not just
    // from the screen.
    case 'RESET_SETTINGS':
      return { settings: initialState.settings, isLoading: true };
    default:
      return state;
  }
}

const AppContext = createContext<{ state: AppState; dispatch: React.Dispatch<AppAction> } | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(appReducer, initialState);
  const { currentUser } = useAuth();

  // Gym settings carry the UPI ID, the payment QR and the pricing structure, so
  // they are login-gated on the server. Nothing on the lock screen needs them —
  // only fetch once someone is actually through the PIN, and drop them on logout.
  useEffect(() => {
    if (!currentUser) {
      dispatch({ type: 'RESET_SETTINGS' });
      return;
    }

    let cancelled = false;

    async function loadSettings() {
      try {
        const dbSettings = await fetchGymSettings();
        if (cancelled) return;

        if (dbSettings) {
          dispatch({
            type: 'SET_SETTINGS',
            payload: {
              gymName: dbSettings.gymName,
              upiId: dbSettings.upiId,
              qrCodeUrl: dbSettings.qrCodeUrl,
              availablePlans: dbSettings.availablePlans,
              batches: dbSettings.batches,
              durations: dbSettings.durations,
              enableSmartEntry: dbSettings.enableSmartEntry,
            },
          });
        } else {
          dispatch({ type: 'SET_SETTINGS', payload: initialState.settings });
        }
      } catch (err) {
        if (cancelled) return;
        console.error('Error fetching settings:', err);
        dispatch({ type: 'SET_SETTINGS', payload: initialState.settings });
      }
    }

    loadSettings();
    return () => { cancelled = true; };
  }, [currentUser]);

  return <AppContext.Provider value={{ state, dispatch }}>{children}</AppContext.Provider>;
}

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
};
