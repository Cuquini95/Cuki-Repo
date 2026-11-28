import { useEffect, useState } from 'react';
import { DOCUMENT_PAGE_SIZE, documentError, listVehicleDocuments, uploadVehicleDocument, type VehicleDocumentMetadata } from '../services/vehicleDocuments';
import { readVehiclePdf } from '../utils/vehicleCollaboration';
import type { ActionResult } from '../store/operationalActions';
import type { TmfEvidenceDocument } from '../types/fleet';

export function TmfExceptionForm({vehicleId,authorize}: {vehicleId:string;
  authorize:(reason:string,source:string,document:TmfEvidenceDocument) => ActionResult}) {
  const [documents,setDocuments] = useState<VehicleDocumentMetadata[]>([]);
  const [id,setId] = useState('');
  const [file,setFile] = useState<File>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    async function load() {
      const rows:VehicleDocumentMetadata[] = [];
      let batch:VehicleDocumentMetadata[];
      do {
        batch=await listVehicleDocuments(vehicleId,rows.length);
        rows.push(...batch);
      } while (live && batch.length === DOCUMENT_PAGE_SIZE);
      if (live) setDocuments(rows);
    }
    void load().catch(e => { if (live) setError(documentError(e)); });
    return () => { live=false; };
  },[vehicleId]);

  return <form className="mt-1 grid max-w-lg gap-2" onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);setError('');
    try {
      const doc = file ? await uploadVehicleDocument(vehicleId,await readVehiclePdf(file)) : documents.find(item => item.id === id);
      if (!doc) throw Error('Selecciona un documento del activo o adjunta el PDF de respaldo.');
      const result=authorize(String(data.get('reason')),String(data.get('evidence')),{
        id:doc.id,name:doc.file_name,sha256:doc.content_sha256,projectId:doc.project_id,vehicleId:doc.vehicle_id,
      });
      if (!result.ok) setError(result.error || 'Revisa la excepción.');
    } catch(e) { setError(documentError(e)); }
    finally { setBusy(false); }
  }}>
    <fieldset disabled={busy} className="grid gap-1">
      <label>Motivo <input name="reason" required className="rounded border px-2 py-1"/></label>
      <label>Folio del respaldo <input name="evidence" required className="rounded border px-2 py-1"/></label>
      {!!documents.length && <label>Documento del activo <select disabled={!!file} value={id} onChange={e => setId(e.target.value)}>
        <option value="">Selecciona un documento</option>
        {documents.map(d => <option key={d.id} value={d.id}>{d.file_name} · {d.created_at.slice(0,10)}</option>)}
      </select></label>}
      <label>Adjuntar PDF de respaldo <input type="file" accept="application/pdf,.pdf" onChange={e => setFile(e.target.files?.[0])}/></label>
      <button disabled={!id && !file} className="justify-self-start rounded border px-3 py-1">Autorizar excepción</button>
    </fieldset>
    {error && <p role="alert" className="text-red-700">{error}</p>}
  </form>;
}
