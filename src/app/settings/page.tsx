'use client';

import React, { useState, useRef } from 'react';
import { useSaveLock } from '@/hooks/useSaveLock';
import { useApp } from '@/context/AppContext';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ChangePinModal } from '@/components/modals/ChangePinModal';
import { ConfirmResetModal } from '@/components/modals/ConfirmResetModal';
import { ActivityLog } from '@/components/settings/ActivityLog';
import { forgetOtherDevices, saveGymSettings } from '@/lib/actions';
import { DEFAULT_BATCHES, DEFAULT_DURATIONS, DEFAULT_PLANS } from '@/lib/settingsDefaults';
import styles from './page.module.css';

export default function Settings() {
  const { state, dispatch } = useApp();
  const { showToast } = useToast();
  const [gymName, setGymName] = useState(state.settings.gymName);
  const [upiId, setUpiId] = useState(state.settings.upiId);
  const [qrPreview, setQrPreview] = useState(state.settings.qrCodeUrl);
  const [newPlan, setNewPlan] = useState('');
  const [newBatch, setNewBatch] = useState('');
  const [newDuration, setNewDuration] = useState('');
  const [enableSmartEntry, setEnableSmartEntry] = useState(state.settings.enableSmartEntry);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [changePinOpen, setChangePinOpen] = useState(false);
  const [changeAdminPinOpen, setChangeAdminPinOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [forgettingDevices, setForgettingDevices] = useState(false);

  const forgetDevices = async () => {
    setForgettingDevices(true);
    const res = await forgetOtherDevices();
    setForgettingDevices(false);
    showToast(res.error ?? 'All other devices will need the PIN again ✓');
  };

  const { busy: savingProfile, run: runSaveProfile } = useSaveLock();

  const saveProfile = () => runSaveProfile(async () => {
    const updated = { gymName: gymName.trim(), upiId: upiId.trim(), qrCodeUrl: qrPreview, enableSmartEntry };
    dispatch({ type: 'UPDATE_SETTINGS', payload: updated });

    await saveGymSettings({
      gym_name: updated.gymName,
      upi_id: updated.upiId,
      qr_code_url: updated.qrCodeUrl,
      enable_smart_entry: updated.enableSmartEntry,
      available_plans: state.settings.availablePlans,
      batches: state.settings.batches,
      durations: state.settings.durations,
    });

    showToast('Gym profile & settings saved! ✓');
  });

  const addItem = async (field: 'availablePlans' | 'batches' | 'durations', value: string, setter: (v: string) => void) => {
    if (!value.trim()) return;
    const newValue = value.trim();
    const newArray = [...state.settings[field], newValue];
    dispatch({ type: 'UPDATE_SETTINGS', payload: { [field]: newArray } });
    setter('');

    const updated = { ...state.settings, [field]: newArray };
    await saveGymSettings({
      gym_name: updated.gymName,
      upi_id: updated.upiId,
      qr_code_url: updated.qrCodeUrl,
      enable_smart_entry: updated.enableSmartEntry,
      available_plans: updated.availablePlans,
      batches: updated.batches,
      durations: updated.durations,
    });
  };

  const removeItem = async (field: 'availablePlans' | 'batches' | 'durations', value: string) => {
    const newArray = state.settings[field].filter(v => v !== value);
    dispatch({ type: 'UPDATE_SETTINGS', payload: { [field]: newArray } });

    const updated = { ...state.settings, [field]: newArray };
    await saveGymSettings({
      gym_name: updated.gymName,
      upi_id: updated.upiId,
      qr_code_url: updated.qrCodeUrl,
      enable_smart_entry: updated.enableSmartEntry,
      available_plans: updated.availablePlans,
      batches: updated.batches,
      durations: updated.durations,
    });
  };

  const handleQrChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = ev => setQrPreview(ev.target?.result as string);
      reader.readAsDataURL(file);
    }
  };

  // The write itself lives in resetPlansAndBatches on the server, behind the
  // reset code. By the time this runs the database has already been changed, so
  // it only brings the in-page state back in line.
  const onResetConfirmed = () => {
    dispatch({ type: 'UPDATE_SETTINGS', payload: { availablePlans: DEFAULT_PLANS, batches: DEFAULT_BATCHES, durations: DEFAULT_DURATIONS } });
    showToast('Settings reset to defaults! ✓');
  };

  return (
    <div className={styles.container}>
      {/* Gym Profile */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>Gym Profile</h2>
        <Input label="Gym Name" value={gymName} onChange={e => setGymName(e.target.value)} />
        <Input label="UPI ID" value={upiId} onChange={e => setUpiId(e.target.value)} />

        <div className={styles.qrSection}>
          <p className="text-label" style={{ color: 'var(--color-text-secondary)' }}>Payment QR Code</p>
          {qrPreview ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={qrPreview} alt="QR Code" className={styles.qrPreview} />
          ) : (
            <div className={styles.qrPlaceholder}>No QR uploaded</div>
          )}
          <input type="file" accept="image/*" ref={fileInputRef} onChange={handleQrChange} style={{ display: 'none' }} />
          <Button variant="ghost" onClick={() => fileInputRef.current?.click()}>
            {qrPreview ? 'Change QR Image' : 'Upload QR Screenshot'}
          </Button>
        </div>

        <div style={{ marginTop: '16px' }}>
          <p className="text-label" style={{ color: 'var(--color-text-secondary)', marginBottom: '8px' }}>Smart Entry (AI Form Filler)</p>
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button 
              variant={enableSmartEntry ? "primary" : "ghost"} 
              onClick={() => setEnableSmartEntry(true)}
            >
              Enabled
            </Button>
            <Button 
              variant={!enableSmartEntry ? "primary" : "ghost"} 
              onClick={() => setEnableSmartEntry(false)}
            >
              Disabled
            </Button>
          </div>
          <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '8px' }}>
            Allow AI-powered copy-pasting of WhatsApp forwards and voice notes when adding members or logging payments.
          </p>
        </div>

        <Button variant="primary" fullWidth onClick={saveProfile} disabled={savingProfile} style={{ marginTop: '16px' }}>{savingProfile ? 'Saving…' : 'Save Profile & Settings'}</Button>
      </div>

      {/* Manage Plans */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>Manage Plans</h2>
        <div className={styles.addRow}>
          <Input label="New Plan Name" value={newPlan} onChange={e => setNewPlan(e.target.value)} onKeyDown={e => e.key === 'Enter' && addItem('availablePlans', newPlan, setNewPlan)} />
          <Button variant="dark" onClick={() => addItem('availablePlans', newPlan, setNewPlan)}>Add</Button>
        </div>
        <div className={styles.tagList}>
          {state.settings.availablePlans.map(p => (
            <div key={p} className={styles.tag}>
              <span>{p}</span>
              <button onClick={() => removeItem('availablePlans', p)} className={styles.removeBtn}>×</button>
            </div>
          ))}
        </div>
      </div>

      {/* Manage Batches */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>Manage Batches</h2>
        <div className={styles.addRow}>
          <Input label='New Batch (e.g. "6-7 AM")' value={newBatch} onChange={e => setNewBatch(e.target.value)} onKeyDown={e => e.key === 'Enter' && addItem('batches', newBatch, setNewBatch)} />
          <Button variant="dark" onClick={() => addItem('batches', newBatch, setNewBatch)}>Add</Button>
        </div>
        <div className={styles.tagList}>
          {state.settings.batches.map(b => (
            <div key={b} className={styles.tag}>
              <span>{b}</span>
              <button onClick={() => removeItem('batches', b)} className={styles.removeBtn}>×</button>
            </div>
          ))}
        </div>
      </div>

      {/* Manage Durations */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>Manage Durations</h2>
        <div className={styles.addRow}>
          <Input label='New Duration (e.g. "45 Days")' value={newDuration} onChange={e => setNewDuration(e.target.value)} onKeyDown={e => e.key === 'Enter' && addItem('durations', newDuration, setNewDuration)} />
          <Button variant="dark" onClick={() => addItem('durations', newDuration, setNewDuration)}>Add</Button>
        </div>
        <div className={styles.tagList}>
          {state.settings.durations.map(d => (
            <div key={d} className={styles.tag}>
              <span>{d}</span>
              <button onClick={() => removeItem('durations', d)} className={styles.removeBtn}>×</button>
            </div>
          ))}
        </div>
      </div>

      {/* Security */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>Security</h2>
        <p className="text-body" style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }}>
          Owners and admins log in with different PINs. The owner PIN opens
          everything, including earnings and expenses. The admin PIN is for the
          front desk and never shows what the gym earns. Both are changed with
          the owner PIN.
        </p>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <Button variant="dark" onClick={() => setChangePinOpen(true)}>🔒 Change Owner PIN</Button>
          <Button variant="dark" onClick={() => setChangeAdminPinOpen(true)}>🔑 Change Admin PIN</Button>
        </div>

        <p className="text-body" style={{ color: 'var(--color-text-secondary)', margin: '24px 0 16px' }}>
          Devices that have logged in before are remembered for 90 days. If a phone
          or tablet is lost, forget them all — every other device will have to enter
          the PIN again. This one stays signed in.
        </p>
        <Button variant="dark" onClick={forgetDevices} disabled={forgettingDevices}>
          {forgettingDevices ? 'Forgetting…' : '📱 Forget all other devices'}
        </Button>
      </div>

      {/* Activity */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>Activity</h2>
        <p className="text-body" style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
          Every change is recorded under the name of whoever was logged in —
          members, payments, attendance, enquiries, expenses, tasks and settings.
        </p>
        <ActivityLog />
      </div>

      {/* Danger Zone */}
      <div className={`${styles.card} ${styles.dangerCard}`}>
        <h2 className={styles.cardTitle} style={{ color: 'var(--color-error)' }}>Danger Zone</h2>
        <p className="text-body" style={{ color: 'var(--color-text-secondary)' }}>
          Reset all plans, batches, and durations back to default values. Your
          current lists are replaced and cannot be recovered, so this asks for
          the 6-digit reset code.
        </p>
        <Button variant="danger" onClick={() => setResetOpen(true)}>Reset Plans & Batches to Default</Button>
      </div>

      {/* Version Footer */}
      <p className={styles.version}>FitnessWynk Admin v1.0.0</p>

      <ChangePinModal isOpen={changePinOpen} onClose={() => setChangePinOpen(false)} target="owner" />
      <ChangePinModal isOpen={changeAdminPinOpen} onClose={() => setChangeAdminPinOpen(false)} target="admin" />

      <ConfirmResetModal
        isOpen={resetOpen}
        onClose={() => setResetOpen(false)}
        onReset={onResetConfirmed}
        current={{
          availablePlans: state.settings.availablePlans,
          batches: state.settings.batches,
          durations: state.settings.durations,
        }}
      />
    </div>
  );
}
