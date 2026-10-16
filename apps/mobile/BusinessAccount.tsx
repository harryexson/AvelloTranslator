import React, { useEffect, useState } from 'react';
import { View, Image, Text, TextInput, ScrollView, StyleSheet, Pressable, Platform, Linking } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import Purchases, { PurchasesPackage } from './businessPurchases';
import { colors as c } from './catalog';
import { vault } from './services';

type Session = { access_token: string; refresh_token: string };
type WorkspaceState = { user: { id: string; email: string }; workspace: null | { id: string; name: string }; subscription: { active: boolean; configured: boolean; expiresAt?: string } };
let purchasesReady = false;
export default function BusinessAccount({ onBack }: { onBack: () => void }) {
  const base = (process.env.EXPO_PUBLIC_BUSINESS_URL || '').replace(/\/$/, '');
  const [session, setSession] = useState<Session | null>(null);
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [signup, setSignup] = useState(false);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [company, setCompany] = useState('');
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false); const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const preview = Constants.executionEnvironment === ExecutionEnvironment.StoreClient || Platform.OS === 'web';
  const sdkKey = Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_REVENUECAT_APPLE_KEY : process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY;
  async function call(action: string, body?: unknown, auth = session, retry = true): Promise<any> {
    if (!base.startsWith('https://')) throw Error('Business accounts are being connected. Please check back after setup is complete.');
    const abort = new AbortController(); const timer = setTimeout(() => abort.abort(), 25000);
    let response: Response;
    try { response = await fetch(`${base}/api/business?action=${action}`, { signal: abort.signal, method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth.access_token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
    finally { clearTimeout(timer); }
    const result = await response.json();
    if (response.status === 401 && auth && retry && action !== 'refresh') {
      const fresh = await call('refresh', { refreshToken: auth.refresh_token }, null, false);
      await vault.set('business-session', JSON.stringify(fresh.session)); setSession(fresh.session);
      return call(action, body, fresh.session, false);
    }
    if (!response.ok) throw Error(result.error || 'Business service unavailable. Please try again.');
    return result;
  }
  async function refresh(auth = session) { const next: WorkspaceState = await call('state', undefined, auth); setState(next); return next; }
  useEffect(() => { if (Platform.OS === 'web') return; let mounted = true; void (async () => { const raw = await vault.get('business-session'); if (!raw || !mounted) return; const saved: Session = JSON.parse(raw); setSession(saved); await refresh(saved); })().catch(() => { if (mounted) setMessage('Please sign in again to your business account.'); }); return () => { mounted = false; }; }, []);
  async function run(action: () => Promise<void>) { setBusy(true); setMessage(''); try { await action(); } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); } }
  async function signIn() {
    const result = await call(signup ? 'sign-up' : 'sign-in', { email: email.trim(), password, company: company.trim(), native: true }, null); setPassword('');
    if (result.confirmationRequired) { setSignup(false); setMessage(result.message); return; }
    await vault.set('business-session', JSON.stringify(result.session)); setSession(result.session); await refresh(result.session);
  }
  async function prepareStore() {
    if (preview) throw Error('Real store purchases require an Avello development or store build. Expo Go can preview this screen but cannot process purchases.');
    if (!sdkKey || !state?.user.id) throw Error('Business store subscriptions are not connected yet.');
    if (!purchasesReady) { Purchases.configure({ apiKey: sdkKey, appUserID: state.user.id }); purchasesReady = true; }
    else await Purchases.logIn(state.user.id);
  }
  const button = (title: string, action: () => Promise<void>, quiet = false) => <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run(action)} style={[s.button, quiet && s.quiet, busy && { opacity: .5 }]}><Text style={[s.buttonText, quiet && { color: c.iris }]}>{title}</Text></Pressable>;
  if (Platform.OS === 'web') return <ScrollView contentContainerStyle={s.content}><Pressable onPress={onBack} accessibilityRole="button"><Text style={s.back}>‹ Back to Avello</Text></Pressable><Text style={s.badge}>Avello Business</Text><Text style={s.hero}>Welcome everyone.</Text><Text style={s.body}>Open your business workspace to sign in on this computer or tablet. Subscribe in the iOS or Android app using the same account.</Text>{button('Open business workspace', async () => { if (!base.startsWith('https://')) throw Error('The business website is being connected.'); await Linking.openURL(`${base}/business.html`); })}{message ? <Text style={s.notice}>{message}</Text> : null}</ScrollView>;
  return <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"><Pressable accessibilityRole="button" onPress={onBack}><Text style={s.back}>‹ Back to Avello</Text></Pressable><Text style={s.badge}>Avello Business</Text><Text style={s.hero}>{state ? 'Welcome everyone.' : 'A better first\nconversation.'}</Text><Text style={s.body}>For your front desk, reception tablet, and computer. One account connects your business subscription across devices.</Text>
    {!state ? <Image resizeMode="contain" source={require('../../assets/avello-front-desk.jpg')} style={s.welcomePhoto} accessibilityLabel="A receptionist welcoming a visitor with one shared tablet" /> : null}
    {!state ? <View style={s.card}><View style={s.tabs}><Pressable accessibilityRole="button" onPress={() => setSignup(false)}><Text style={[s.tab, !signup && { color: c.iris }]}>Sign in</Text></Pressable><Pressable accessibilityRole="button" onPress={() => setSignup(true)}><Text style={[s.tab, signup && { color: c.iris }]}>Create account</Text></Pressable></View>{signup ? <><Text style={s.label}>Organization name</Text><TextInput accessibilityLabel="Organization name" value={company} onChangeText={setCompany} style={s.input} maxLength={100} autoComplete="organization" /></> : null}<Text style={s.label}>Work email</Text><TextInput accessibilityLabel="Business email" value={email} onChangeText={setEmail} style={s.input} keyboardType="email-address" autoCapitalize="none" autoComplete="email" /><Text style={s.label}>Password</Text><TextInput accessibilityLabel="Business password" value={password} onChangeText={setPassword} style={s.input} secureTextEntry autoComplete={signup ? 'new-password' : 'current-password'} maxLength={256} />{button(signup ? 'Create business account' : 'Sign in', signIn)}{!signup && base ? button('Forgot password?', async () => { await Linking.openURL(`${base}/business.html?action=recovery`); }, true) : null}</View> : <>
      <View style={s.card}><Text style={s.title}>{state.workspace?.name || 'Name your organization'}</Text><Text style={s.body}>{state.user.email}</Text>{!state.workspace ? <><TextInput accessibilityLabel="Workspace name" placeholder="Organization name" value={company} onChangeText={setCompany} maxLength={100} style={s.input} />{button('Create workspace', async () => { await call('create-workspace', { company, useCase: 'hospitality' }); await refresh(); })}</> : <Text style={[s.status, { color: state.subscription.active ? '#347350' : c.muted }]}>{state.subscription.active ? 'Business subscription active' : 'Business subscription needed'}</Text>}</View>
      {state.workspace ? <View style={s.card}><Text style={s.title}>One subscription. Every welcome.</Text><Text style={s.body}>Subscribe using this account. Then sign in on your front-desk computer or tablet with the same email.</Text>{state.subscription.active ? button('Open front-desk website', async () => { await Linking.openURL(`${base}/business.html`); }) : button('View business subscriptions', async () => { await prepareStore(); const offerings = await Purchases.getOfferings(); const offering = offerings.all[process.env.EXPO_PUBLIC_REVENUECAT_BUSINESS_OFFERING || 'business']; if (!offering?.availablePackages.length) throw Error('No business subscription products are available in this store yet.'); setPackages(offering.availablePackages); })}
      {packages.map(pkg => <View key={pkg.identifier} style={s.plan}><Text style={s.title}>{pkg.product.title}</Text><Text style={s.body}>{pkg.product.description}</Text><Text style={s.price}>{pkg.product.priceString}<Text style={s.caption}> · {({P1M:'per month',P1Y:'per year',P1W:'per week'} as Record<string,string>)[pkg.product.subscriptionPeriod || ''] || 'Subscription'}</Text></Text>{button('Continue in the store', async () => { await prepareStore(); await Purchases.purchasePackage(pkg); const next = await refresh(); setMessage(next.subscription.active ? 'Your business subscription is active on this account.' : 'Purchase received. Please wait a moment and refresh your subscription.'); setPackages([]); })}</View>)}
      {button('Restore store purchase', async () => { await prepareStore(); await Purchases.restorePurchases(); const next = await refresh(); setMessage(next.subscription.active ? 'Business subscription restored.' : 'No active business subscription was found for this account.'); }, true)}{button('Refresh subscription', async () => { const next = await refresh(); setMessage(next.subscription.active ? 'Business subscription active.' : 'No active business subscription found yet.'); }, true)}<Text style={s.caption}>The store displays localized pricing and renewal terms before you confirm. Manage cancellation in your Apple or Google subscription settings.</Text>{preview ? <Text style={s.notice}>Expo Go previews the design. Use a development build or store testing build for real purchases.</Text> : null}</View> : null}
      {button('Sign out of business account', async () => { await call('sign-out', {}); await vault.remove('business-session'); setSession(null); setState(null); setPackages([]); if (purchasesReady) await Purchases.logOut(); }, true)}
    </>}
    {message ? <Text accessibilityRole="alert" style={s.notice}>{message}</Text> : null}<Text style={s.caption}>Visitor conversations are not saved by default. Business workspace access is checked securely against your subscription.</Text></ScrollView>;
}
const s = StyleSheet.create({ welcomePhoto:{width:'100%',aspectRatio:1.5,borderRadius:22}, content:{padding:24,gap:18,paddingBottom:45},back:{color:c.iris,fontSize:15},badge:{color:c.iris,fontSize:13,fontWeight:'700'},hero:{fontSize:38,lineHeight:44,fontWeight:'700',letterSpacing:-1.5,color:c.ink},body:{fontSize:15,lineHeight:23,color:c.muted},card:{backgroundColor:c.white,padding:22,borderRadius:24,gap:14},title:{fontSize:21,fontWeight:'700',color:c.ink},tabs:{flexDirection:'row',gap:25,marginBottom:8},tab:{fontSize:16,fontWeight:'700',color:c.muted},input:{borderWidth:1,borderColor:'#DDD5EA',borderRadius:12,padding:14,fontSize:16,color:c.ink},label:{fontSize:13,fontWeight:'600',color:c.ink},button:{backgroundColor:c.iris,padding:16,borderRadius:14,minHeight:48,alignItems:'center'},quiet:{backgroundColor:c.pale},buttonText:{fontSize:14,fontWeight:'700',color:c.white},caption:{fontSize:12,lineHeight:19,color:c.muted},notice:{fontSize:13,lineHeight:21,color:'#75536F',backgroundColor:c.apricot,padding:17,borderRadius:14},status:{fontSize:14,fontWeight:'700'},plan:{padding:17,borderWidth:1,borderColor:'#D8D0EA',borderRadius:15,gap:12},price:{fontSize:24,fontWeight:'700',color:c.iris} });
