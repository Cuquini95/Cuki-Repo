import {useState} from 'react';
import {ask,type Answer} from '../utils/decisionSupport/operations';

export function DecisionQuestion({answers}:{answers:Answer[]}) {
  const [question,setQuestion]=useState(''),[submitted,setSubmitted]=useState('');
  const result=ask(answers,submitted);
  return <details className="rounded border bg-white p-3 text-sm">
    <summary className="cursor-pointer font-semibold">Consultar mi información en español</summary>
    <form className="mt-2 space-y-2" onSubmit={e=>{e.preventDefault();setSubmitted(question)}}>
      <label className="block">Pregunta<input aria-label="Pregunta sobre mi información" className="block w-full rounded border p-2" value={question} onChange={e=>{setQuestion(e.target.value);setSubmitted('')}} required/></label>
      <button className="rounded border px-3 py-1">Consultar</button>
      <details><summary>Consultas disponibles</summary><ul>{answers.map(a=><li key={a.question}><button type="button" onClick={()=>{setQuestion(a.question);setSubmitted(a.question)}} className="text-left text-brand-700 underline">{a.question}</button></li>)}</ul></details>
    </form>
    {submitted && <div role="status" className="mt-2 break-words">{result?<><b>{result.answer}</b><p>{result.sources.length?'Folios · '+result.sources.join(', '):'Sin folios en la selección autorizada.'}</p></>:'Sin respuesta respaldada para esta pregunta en tu mesa.'}</div>}
  </details>;
}
