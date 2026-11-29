import { useEffect, useState } from 'react';
import { DOCUMENT_PAGE_SIZE, documentError, listVehicleDocuments, uploadVehicleDocument, type VehicleDocumentMetadata } from '../services/vehicleDocuments';
import { readVehiclePdf } from '../utils/vehicleCollaboration';
import type { ActionResult } from '../store/operationalActions';
import type { TmfEvidenceDocument } from '../types/fleet';

const inputClass =
  'mt-1 block h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#215acb] focus:outline-none focus:ring-2 focus:ring-[#215acb]/20 disabled:bg-slate-100';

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

  return (
    <form
      className="mt-3 grid max-w-lg gap-3 rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 text-xs"
      onSubmit={async event => {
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
      }}
    >
      <fieldset disabled={busy} className="grid gap-3">
        <label className="block font-medium text-slate-700">
          Motivo
          <input name="reason" required className={inputClass}/>
        </label>
        <label className="block font-medium text-slate-700">
          Folio del respaldo
          <input name="evidence" required className={inputClass}/>
        </label>
        {!!documents.length && (
          <label className="block font-medium text-slate-700">
            Documento del activo
            <select className={inputClass} disabled={!!file} value={id} onChange={e => setId(e.target.value)}>
              <option value="">Selecciona un documento</option>
              {documents.map(d => <option key={d.id} value={d.id}>{d.file_name} · {d.created_at.slice(0,10)}</option>)}
            </select>
          </label>
        )}
        <label className="block font-medium text-slate-700">
          Adjuntar PDF de respaldo
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-[#eef4ff] file:px-2.5 py-1 file:text-xs file:font-semibold file:text-[#163f92] hover:file:bg-[#dce8ff]"
            onChange={e => setFile(e.target.files?.[0])}
          />
        </label>
        <button
          type="submit"
          disabled={!id && !file}
          className="inline-flex min-h-9 justify-self-start items-center rounded-lg bg-[#215acb] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1b4fb6] disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          Autorizar excepción
        </button>
      </fieldset>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-700">{error}</p>}
    </form>
  );
}
