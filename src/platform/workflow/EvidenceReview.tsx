import { useState } from 'react'
import { apiRequest } from '../../lib/api'
import type { ProductionOpportunity, ValidationRecord } from '../types'
import { financialRevisionPatch, type FinancialDispute } from '../../../server/lib/financial-disputes'
import { evidenceReference } from '../../../server/lib/evidence-trail'

export function EvidenceReview({path,record,opportunity,dispute,onChanged,onClarify}:{
  path:string
  record:ValidationRecord
  opportunity:ProductionOpportunity
  dispute?:FinancialDispute
  onChanged:(message:string)=>void
  onClarify:(question:string)=>void
}) {
  const [reason,setReason]=useState('')
  const [confidence,setConfidence]=useState(record.confidence)
  const [error,setError]=useState('')
  const [pending,setPending]=useState(false)
  const code=evidenceReference(record.id,1)
  const patch=dispute && financialRevisionPatch(opportunity,dispute)
  const trusted=record.evidenceType!=='assumption' && !['ai_assisted','benchmark','assumption'].includes(record.provenance)
  const question=dispute ? 'Please confirm the current '+dispute.changes.map(change=>change.label.toLowerCase()).join(' and ')+' for '+opportunity.title+' and provide the source and effective date.'
    : 'Please clarify this statement about '+opportunity.title+' and provide supporting evidence. “'+record.response.slice(0,350)+'”'

  async function save(action:'confirmed'|'rejected'|'revision'){
    if (pending || reason.trim().length<8) return
    setPending(true)
    setError('')
    try{
      if(action==='revision'){
        if (!patch || !dispute) return
        await apiRequest(path+'/opportunities/'+opportunity.id,{method:'PATCH',body:JSON.stringify({
          expectedVersion:opportunity.version,
          financialReview:{validationId:record.id,validationVersion:record.version,reason:reason.trim()},
        })})
        onChanged(code+' applied. Check the ranges and review remaining evidence before validating the value.')
      }else{
        await apiRequest(path+'/validations/'+record.id+'/attest',{method:'POST',body:JSON.stringify({
          expectedVersion:record.version,outcome:action,rationale:reason.trim(),confidence:action==='confirmed'?confidence:'unverified',
        })})
        onChanged(code+' '+action+'. The saved figures are unchanged.')
      }
      setReason('')
    }catch(e){setError(e instanceof Error?e.message:'Review could not be saved.')}
    finally{setPending(false)}
  }
  const disabled=pending || reason.trim().length<8
  return <details className="evidence-review">
    <summary>Review {code}</summary>
    <p>{dispute?'Compare the figures above. Rejecting this statement keeps the saved case.':'Confirm only what the source supports. This review leaves the financial model unchanged.'}</p>
    <label>Reason for review<textarea maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Record why you accept or reject this statement (at least 8 characters)."/></label>
    {!dispute && trusted && <label>Confidence in the statement<select value={confidence} onChange={e=>setConfidence(e.target.value as typeof confidence)}>
      <option value="unverified">Choose confidence</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
    </select></label>}
    {patch && <p>Applying reopens value validation and removes range limits crossed by the new base. The source stays available for separate review.</p>}
    <div className="evidence-review-actions">
      {patch && <button type="button" className="primary-button" disabled={disabled} onClick={()=>void save('revision')}>Apply revised figures</button>}
      {!dispute && trusted && <button type="button" className="primary-button" disabled={disabled||confidence==='unverified'} onClick={()=>void save('confirmed')}>Confirm quote</button>}
      <button type="button" className="secondary-button" disabled={disabled} onClick={()=>void save('rejected')}>Reject statement</button>
      <button type="button" className="secondary-button" disabled={pending} onClick={()=>onClarify(question)}>Ask for clarification</button>
    </div>
    {error&&<p role="alert">{error}</p>}
  </details>
}
