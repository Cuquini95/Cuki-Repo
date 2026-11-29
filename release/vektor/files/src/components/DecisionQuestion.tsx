import {useState} from 'react';
import {ask,type Answer} from '../utils/decisionSupport/operations';

export function DecisionQuestion({answers}:{answers:Answer[]}) {
  const [question,setQuestion]=useState(''),[submitted,setSubmitted]=useState('');
  const result=ask(answers,submitted);
  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-xs">
      <summary className="cursor-pointer font-semibold text-slate-900">Consultar mi información en español</summary>
      <form className="mt-3 space-y-3" onSubmit={e=>{e.preventDefault();setSubmitted(question)}}>
        <label className="block font-medium text-slate-700">
          Pregunta
          <input
            aria-label="Pregunta sobre mi información"
            className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#215acb] focus:outline-none focus:ring-2 focus:ring-[#215acb]/20"
            value={question}
            onChange={e=>{setQuestion(e.target.value);setSubmitted('')}}
            required
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className="inline-flex min-h-9 items-center rounded-lg bg-[#215acb] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1b4fb6]">
            Consultar
          </button>
        </div>
        <details className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <summary className="cursor-pointer font-medium text-slate-700">Consultas disponibles ({answers.length})</summary>
          <ul className="mt-2 space-y-1.5">
            {answers.map(a=>(
              <li key={a.question}>
                <button
                  type="button"
                  onClick={()=>{setQuestion(a.question);setSubmitted(a.question)}}
                  className="text-left font-medium text-[#1b4fb6] hover:underline"
                >
                  {a.question}
                </button>
              </li>
            ))}
          </ul>
        </details>
      </form>
      {submitted && (
        <div role="status" className="mt-3 rounded-lg border border-[#b9d2ff] bg-[#eef4ff] p-3 break-words text-slate-900">
          {result ? (
            <>
              <div className="font-semibold text-[#163f92]">{result.answer}</div>
              <p className="mt-1 font-mono text-[11px] text-slate-600">
                {result.sources.length ? 'Folios · ' + result.sources.join(', ') : 'Sin folios en la selección autorizada.'}
              </p>
            </>
          ) : (
            <p className="text-slate-700">Sin respuesta respaldada para esta pregunta en tu mesa.</p>
          )}
        </div>
      )}
    </details>
  );
}
