'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Alert, Modal } from './ui';

export default function DeleteModal({ what, name, path, onClose, onDone }: { what: string; name: string; path: string; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go() {
    setBusy(true);
    try {
      await api(path, { method: 'DELETE' });
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title={`Delete ${what}?`} onClose={onClose}>
      <p><b>{name}</b> will be deleted for good. This only works if it was never used in a transaction.</p>
      <Alert>{error}</Alert>
      <div className="actions"><button className="btn" onClick={onClose}>Cancel</button><button className="btn danger" disabled={busy} onClick={go}>Delete</button></div>
    </Modal>
  );
}
