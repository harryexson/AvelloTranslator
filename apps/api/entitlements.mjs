import assert from 'node:assert/strict';
// Store verification adapters must be supplied by the configured Apple/Google service.
// Client receipts alone can NEVER activate an entitlement.
export async function verifyEntitlement({store,receipt,subjectId},verifiers){
 assert.ok(['apple','google'].includes(store),'Unsupported store');
 if(!verifiers[store])throw new Error('Store purchases are not configured.');
 const result=await verifiers[store].verify(receipt);
 if(!result.valid||result.subjectId!==subjectId||result.revoked||!result.transactionId||!result.productId)throw new Error('Purchase could not be verified.');
 if(result.expiresAt&&new Date(result.expiresAt)<=new Date())throw new Error('Purchase has expired.');
 return {subjectId,store,transactionId:result.transactionId,productId:result.productId,expiresAt:result.expiresAt??null,verifiedAt:new Date().toISOString()};
}
export function requireOrganizationMember(db,organizationId,subjectId){
 const member=db.prepare('SELECT role FROM memberships WHERE organization_id=? AND subject_id=?').get(organizationId,subjectId);
 if(!member)throw new Error('Organization access denied.');return member;
}
export const productKinds=Object.freeze(['free','subscription','travel-pass','business']);
