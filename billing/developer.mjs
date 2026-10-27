const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const DEVELOPER_UNLIMITED_SECONDS=2_147_483_647;
/** Server-only allowlist. IDs are provisioned directly in Neon and never sent as a client-side secret. */
export function hasDeveloperAccess(user,environment=process.env){
 if(environment.AVELLO_DEVELOPER_ACCESS_ENABLED!=='1'||!UUID.test(user?.id||''))return false;
 return String(environment.AVELLO_DEVELOPER_USER_IDS||'').split(',').map(id=>id.trim()).filter(id=>UUID.test(id)).includes(user.id);
}
