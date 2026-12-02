import ModuleAvailability from './ModuleAvailability';
import {BillingAccess,getSelectedAccess,submitAccountTurn} from './billingClient';
import React, { useState, useEffect, useRef, useEffectEvent } from "react";
import {
  View,
  Image,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  Modal,
  Switch,
  AppState,
  Share,
  Platform,
  Linking,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import {
  AudioModule,
  useAudioRecorder,
  useAudioRecorderState,
  useAudioPlayer,
  RecordingPresets,
  setAudioModeAsync,
} from "expo-audio";
import { readAudio, audioFile, removeAudio } from "./audioFiles";
import * as Clipboard from "expo-clipboard";
import { colors as c, languages, language, modes, Turn } from "./catalog";
import { vault, request, ApiError } from "./services";
import SubscriptionAccount from './SubscriptionAccount';
type Screen =
  | "onboarding"
  | "home"
  | "setup"
  | "conversation"
  | "history"
  | "settings"
  | "business"
  | "subscription";
const isPrivateTestAddress = (address: string) =>
  /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/.test(address);
function Button({
  title,
  onPress,
  quiet = false,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  quiet?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        quiet && s.quiet,
        { opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
      ]}
    >
      <Text style={[s.buttonText, quiet && { color: c.iris }]}>{title}</Text>
    </Pressable>
  );
}
function AppContent() {
  const [screen, setScreen] = useState<Screen>("onboarding");
  const [settingsReturn, setSettingsReturn] = useState<Screen>("home");
  const [step, setStep] = useState(0);
  const [pair, setPair] = useState(["en", "es"]);
  const [mode, setMode] = useState("Everyday");
  const [picker, setPicker] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const localPreview=Platform.OS==="web" && __DEV__;
  const [base, setBase] = useState(localPreview?"http://127.0.0.1:8787":process.env.EXPO_PUBLIC_API_BASE_URL || "");
  const localDeviceTest = Platform.OS !== "web" && __DEV__ && (() => { try { return isPrivateTestAddress(new URL(base).hostname); } catch { return false; } })();
  const [billingAccess,setBillingAccess]=useState<BillingAccess|null>(null);
  const [access, setAccess] = useState("");
  const [token, setToken] = useState("");
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState("Ready when you are");
  const [error, setError] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const historyKey=billingAccess?.account.kind==='consumer'?`history.${billingAccess.account.id}`:null;
  const activeHistoryKey=useRef(historyKey);activeHistoryKey.current=historyKey;
  const [historyScope,setHistoryScope]=useState<string|null>(null);
  const [storedHistory, setHistory] = useState<
    { id: string; date: string; pair: string[]; turns: Turn[] }[]
  >([]);
  const history=historyKey&&historyScope===historyKey?storedHistory:[];
  useEffect(()=>{
    let cancelled=false;
    setHistory([]);setHistoryScope(null);
    if(historyKey)void vault.get(historyKey).then(saved=>{
      if(cancelled)return;
      const parsed=saved?JSON.parse(saved):[];
      setHistory(Array.isArray(parsed)?parsed:[]);setHistoryScope(historyKey);
    }).catch(()=>{if(!cancelled)setError('Saved conversations could not be loaded.');});
    return()=>{cancelled=true;};
  },[historyKey]);
  const [auto, setAuto] = useState(false);
  const [flip, setFlip] = useState(true);
  const [hold, setHold] = useState(false);
  const [sheet, setSheet] = useState<"transcript" | "phrases" | null>(null);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [typedSource, setTypedSource] = useState("en");
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const recording = useAudioRecorderState(recorder, 100);
  const player = useAudioPlayer(null);
  const held = useRef(false);
  const finishing = useRef(false);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(false);
  const direction = useRef("en");
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const autoRef = useRef(false);
  const spoken = useRef(false);
  const lastVoice = useRef(0);
  const speechStarted = useRef(0);
  const started = useRef(0);
  const files = useRef<string[]>([]);
  const screenRef = useRef(screen);
  const [working, setWorking] = useState(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);
  useEffect(() => {
    (async () => {
      const done = await vault.get("onboarded");
      if (done) setScreen("home");
      const b = await vault.get("backend");
      if (b && !localPreview && __DEV__) setBase(b);
      if (!__DEV__ && !localPreview) await vault.remove("backend");
      const prefs=await vault.get("preferences");if(prefs){try{const p=JSON.parse(prefs);if(Array.isArray(p.pair)&&p.pair.length===2&&p.pair.every((code:string)=>languages.some(l=>l.code===code)))setPair(p.pair);if(modes.includes(p.mode))setMode(p.mode);setFlip(p.flip!==false);setHold(p.hold===true);}catch{}}
      const t = await vault.get("token");
      if (t && !localPreview && __DEV__) {
        setToken(t);
        setConnected(true);
      }
      if (!__DEV__ && !localPreview) await vault.remove("token");
      if(localPreview){try{const session=await request("http://127.0.0.1:8787","/local-session",{});setToken(session.token);setConnected(true);}catch{setError("Start the local speech service, then tap to speak to reconnect.");}}
      // Legacy device-wide history has no verified owner; never expose it to a signed-in account.
    })().catch(() => setError("Device storage is unavailable."));
    return () => {
      controller.current?.abort();
    };
  }, [localPreview]);
  async function cleanFiles() {
    for (const uri of files.current) {
      await removeAudio(uri).catch(() => {});
    }
    files.current = [];
  }
  async function pause() {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    autoRef.current = false;
    setAuto(false);
    generation.current++;
    controller.current?.abort();
    player.pause();
    setPlaying(false);
    if (recorder.isRecording) {
      await recorder.stop();
      if (recorder.uri) await removeAudio(recorder.uri).catch(() => {});
    }
    busy.current = false;
    setWorking(false);
    setStatus("Paused");
    await cleanFiles();
  }
  const onAppState=useEffectEvent((state:string)=>{if(state==="background"||(state==="inactive"&&recorder.isRecording)){void pause();if(billingAccess?.account.kind==='business'){setTurns([]);setText('');setEditing(null);}}});
  useEffect(() => {
    const sub = AppState.addEventListener("change", state=>onAppState(state));
    return () => sub.remove();
  }, []);
  const clearIdleVisitor=useEffectEvent(()=>{void pause().then(()=>{setTurns([]);setText('');setEditing(null);setStatus('Visitor conversation cleared after inactivity');});});
  useEffect(()=>{if(billingAccess?.account.kind!=='business'||screen!=='conversation')return;const timer=setTimeout(()=>clearIdleVisitor(),300000);return()=>clearTimeout(timer);},[billingAccess?.account.kind,screen,turns.length]);
  async function ensureConnection(){
    if(billingAccess){if(!await vault.get("billing-session")||await vault.get("billing-selected-account")!==billingAccess.account.id){setBillingAccess(null);setTurns([]);throw Error("Sign in and select your account again.");}return;}
    if(localPreview && !connected){
      setStatus("Connecting…");
      try{const session=await request("http://127.0.0.1:8787","/local-session",{});setBase("http://127.0.0.1:8787");setToken(session.token);setConnected(true);setStatus("Ready when you are");return;}
      catch(e){setStatus("Connection needed");throw Error("Local speech connection: "+(e as Error).message+". Check that npm run preview:api is running.");}
    }
    if(!connected || !token){
      if(localDeviceTest){await provisionDeviceSession();return;}
      setStatus("Connection needed");throw Error("Connect the Speakira test service in Settings before speaking. The tester access code is in your local .env file; it is different from your OpenAI key.");
    }
    // Session validity and reachability are checked by the turn request itself.
    // A separate /usage request here added a full network round-trip before
    // every recording began, making the microphone feel unresponsive.
  }
  async function provisionDeviceSession(){
    setStatus("Connecting to the local speech service…");
    try{
      const result=await request(base,"/device-session",{});
      await vault.set("backend",base);
      await vault.set("token",result.token);
      setToken(result.token);setConnected(true);setStatus("Connected securely");
    }catch(e){
      setStatus("Connection needed");
      const message=e instanceof ApiError
        ? `Speakira’s local API responded (${e.status}): ${e.message}`
        : `No response from ${base} (${(e as Error).message}). Keep your phone and computer on the same Wi-Fi, turn off VPN/guest Wi-Fi, and allow Node.js through Windows Firewall on Private networks.`;
      setError(message);
      throw Error(message);
    }
  }
  async function connect() {
    setError("");
    setWorking(true);
    try {
      const result = await request(base, "/session", { accessCode: access });
      await vault.set("backend", base);
      await vault.set("token", result.token);
      setToken(result.token);
      setAccess("");
      setConnected(true);
      setStatus("Connected");
      if(settingsReturn==="conversation")setScreen("conversation");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  async function begin(source: string) {
    if (busy.current || finishing.current || recorder.isRecording) return;

    busy.current = true;
    setError("");
    const epoch = generation.current;
    try {
      await ensureConnection();
      if(epoch!==generation.current)return;
      player.pause();
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted)
        throw Error(
          "Microphone permission is needed. Enable it in your phone settings.",
        );
      if (epoch !== generation.current) return;
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
      });
      await recorder.prepareToRecordAsync();
      if (epoch !== generation.current || (source !== "auto" && hold && !held.current)) return;
      direction.current = source;
      spoken.current = false;
      speechStarted.current = 0;
      lastVoice.current = Date.now();
      started.current = Date.now();
      recorder.record();
      setStatus("Listening…");
    } catch (e) {
      setError((e as Error).message);
      autoRef.current = false;
      setAuto(false);
    } finally {
      busy.current = false;
    }
  }
  async function play(turn: Turn) {
    if (!turn.audio) return;
    player.pause();
    await setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
      shouldPlayInBackground: false,
    });
    const uri = await audioFile(turn.audio);
    files.current.push(uri);
    player.replace({ uri });
    player.play();
    setPlaying(true);
    setStatus("Speaking…");
  }
  async function submit(payload: Record<string, unknown>) {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    setError("");
    const epoch = generation.current;
    controller.current = new AbortController();
    setStatus("Interpreting…");
    const timeout = setTimeout(() => controller.current?.abort(), 120000);
    try {
      if (editing && !billingAccess)
        await request(
          base,
          "/context",
          undefined,
          token,
          controller.current.signal,
          "DELETE",
        );
      const result: Turn & {billing?:BillingAccess} = billingAccess ? await submitAccountTurn(billingAccess,{...payload,pair,mode},controller.current.signal) : await request(
        base,
        "/turn",
        {
          ...payload,
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          pair,
          mode,
        },
        token,
        controller.current.signal,
      );
      if (epoch !== generation.current) return;
      setTurns((old) =>
        editing
          ? old.map((t) => (t.id === editing ? result : t))
          : [...old, result],
      );
      if(result.billing){setBillingAccess(result.billing);if(result.billing.usage?.warning)setError(`${result.billing.usage.warning}% of this month’s allowance used. ${Math.floor(result.billing.usage.remainingSeconds/60)} minutes remain.`);}
      setEditing(null);
      setText("");
      setSheet(null);
      if (result.audio) await play(result);
      else {
        setStatus("Translation ready");
        setError(
          result.audioError || "Audio unavailable. Read the translation below.",
        );
        autoRef.current = false;
        setAuto(false);
      }
    } catch (e) {
      if (epoch === generation.current) {
        if(e instanceof ApiError && e.status===401){setConnected(false);setToken("");await vault.remove("token");}
        setError(
          (e as Error).name === "AbortError"
            ? "Request stopped. Try again."
            : (e as Error).message,
        );
        setStatus("Try again");
        autoRef.current = false;
        setAuto(false);
      }
    } finally {
      clearTimeout(timeout);
      if (epoch === generation.current) {
        busy.current = false;
        setWorking(false);
      }
    }
  }
  async function finish() {
    if (finishing.current || busy.current || !recorder.isRecording) return;
    finishing.current=true;let uri:string|null=null;const epoch=generation.current;
    try {
      await recorder.stop();uri=recorder.uri;if(!uri)throw Error('Recording was interrupted. Please try again.');
      if(epoch!==generation.current)return;
      if(Date.now()-started.current<350)throw Error('That recording was too short. Speak for a moment, then tap to interpret.');
      setStatus('Sending your voice…');const audio=await readAudio(uri);if(epoch!==generation.current)return;
      await submit({audio,mime:Platform.OS==='web'?'audio/webm':'audio/mp4',source:direction.current});
    } catch(e){setError((e as Error).message);autoRef.current=false;setAuto(false);setStatus('Ready to try again');}
    finally{finishing.current=false;if(uri)await removeAudio(uri).catch(()=>{});}
  }
  async function renewSilentRecording(){
    if(busy.current||finishing.current||!recorder.isRecording)return;
    busy.current=true;const epoch=generation.current;
    try{await recorder.stop();if(recorder.uri)await removeAudio(recorder.uri).catch(()=>{});}
    catch(e){setError((e as Error).message);autoRef.current=false;setAuto(false);}
    finally{busy.current=false;}
    if(epoch===generation.current&&autoRef.current)await begin('auto');
  }
  const onRecordingTick=useEffectEvent(() => {
    if (!recording.isRecording) return;
    const now = Date.now();
    // Keep long pre-speech silence out of uploads so STT doesn't spend time
    // processing an idle recording before a conversation turn begins.
    if(autoRef.current&&!spoken.current&&now-started.current>10000){void renewSilentRecording();return;}
    // Expo reports input level in dBFS. Ignore low-level room noise so Auto
    // doesn't mistake it for speech and hold the recording until its timeout.
    if ((recording.metering ?? -160) > -42) {
      if (!spoken.current) speechStarted.current = now;
      spoken.current = true;
      lastVoice.current = now;
    }
    if (
      (now - started.current > (billingAccess ? 19000 : 30000) && (!autoRef.current || spoken.current)) ||
      (autoRef.current && spoken.current && now - lastVoice.current > 450) ||
      (autoRef.current && spoken.current && now - speechStarted.current > 12000)
    )
      void finish();

  });
  useEffect(()=>{onRecordingTick();},[recording.durationMillis]);
  const onPlaybackTick=useEffectEvent((didJustFinish:boolean) => {
    if (playing && didJustFinish) {
      setPlaying(false);
      setStatus("Ready when you are");
      resumeTimer.current = setTimeout(() => {
        if (autoRef.current && screenRef.current === "conversation")
          void begin("auto");
      }, 200);
    }
  });
  useEffect(()=>{const sub=player.addListener("playbackStatusUpdate",state=>onPlaybackTick(state.didJustFinish));return()=>sub.remove();},[player]);
  async function enter() {
    if (!billingAccess && !__DEV__) {
      const selected=await getSelectedAccess();if(!selected){setError("Sign in and choose an account before starting a conversation.");setScreen("subscription");return;}if(!selected.canInterpret){setError(selected.account.kind==='business'?"This organization has no verified active plan. The owner can review business billing.":"This personal account has no active interpretation allowance.");setScreen("subscription");return;}if(!selected.speechEnabled){setError("Your account is available, but the speech service is temporarily unavailable.");setScreen("subscription");return;}setBillingAccess(selected);
    }
    if (pair[0] === pair[1]) {
      setError("Choose two different languages.");
      return;
    }
    await vault.set("preferences",JSON.stringify({pair,mode,flip,hold}));
    await pause();
    setTurns([]);
    setError("");
    setStatus("Ready when you are");
    setTypedSource(pair[0]);
    setScreen("conversation");
    if (token && !billingAccess)
      await request(
        base,
        "/context",
        undefined,
        token,
        undefined,
        "DELETE",
      ).catch(() => {});
  }
  async function save() {
    if (!turns.length) return;
    if(billingAccess?.account.kind==='business'){setError("Business visitor conversations stay on this screen and are cleared for the next visitor.");return;}
    const key=historyKey;
    if(!key||historyScope!==key){setError('Select your personal workspace and wait for its saved conversations to load.');return;}
    const item = {
      id: String(Date.now()),
      date: new Date().toLocaleString(),
      pair,
      turns: turns.map(({ audio, ...t }) => ({ ...t, audio: null })),
    };
    const next = [item, ...history].slice(0, 5);
    const encoded = JSON.stringify(next);
    if (encoded.length > 18000) {
      setError(
        "This transcript is too large for secure storage. Use Share transcript instead.",
      );
      return;
    }
    await vault.set(key, encoded);
    if(activeHistoryKey.current!==key)return;
    setHistory(next);
    setStatus("Transcript saved on this phone");setSheet(null);
  }
  const latest = turns[turns.length - 1];
  const header = (title: string, back: Screen = "home") => (
    <View style={s.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() => {
          void pause();
          setScreen(back);
        }}
      >
        <Text style={s.back}>‹</Text>
      </Pressable>
      <Text style={s.smallTitle}>{title}</Text>
      <Text style={s.logoSmall}>speakira</Text>
    </View>
  );
  return (
    <SafeAreaView style={s.safe}>
      <View style={s.app}>
        {screen === 'subscription' ? <SubscriptionAccount onBack={() => setScreen('home')} onDisconnect={()=>{void pause().then(()=>{setBillingAccess(null);setTurns([]);setText('');});}} onUse={a=>{void pause().then(()=>{setTurns([]);setBillingAccess(a);setMode('Everyday');setScreen('setup');});}} /> : null}
        {screen === 'business' ? <SubscriptionAccount business onBack={() => setScreen('home')} onDisconnect={()=>{void pause().then(()=>{setBillingAccess(null);setTurns([]);setText('');});}} onUse={a=>{void pause().then(()=>{setTurns([]);setBillingAccess(a);setMode('Business');setScreen('setup');});}} /> : null}
        {screen === "onboarding" ? (
          <LinearGradient
            colors={["#EEE9FF", "#FFFFFF", "#FFF0E6"]}
            style={s.onboarding}
          >
            <Text style={s.logo}>speakira</Text>
            <Image resizeMode="contain" source={step === 0 ? require('../../assets/speakira-airport-help.jpg') : step === 2 ? require('../../assets/speakira-front-desk.jpg') : step === 3 ? require('../../assets/speakira-colleagues.jpg') : require('../../assets/speakira-shared-journey.jpg')} style={s.onboardingPhoto} accessibilityLabel={step === 0 ? "A younger woman helping an elderly traveler communicate through Speakira at an airport" : step === 2 ? "A warm welcome at reception" : step === 3 ? "Colleagues sharing a conversation around a tablet" : "Two women getting to know each other over one shared phone"} />
            <Text style={s.eyebrow}>ONE PHONE. TWO PEOPLE.</Text>
            <Text style={s.hero}>
              {
                [
                  "A little closer.\nIn any language.",
                  "Speak your\nlanguage.",
                  "They speak\ntheirs.",
                  "Understand\neach other.",
                  "Your next conversation\nstarts here.",
                ][step]
              }
            </Text>
            <Text style={s.body}>
              {
                [
                  "Break the language barrier, one real conversation at a time.",
                  "Choose your language. Tap your side and speak naturally.",
                  "Place the phone between you. Their side faces them.",
                  "Speakira reads the interpretation aloud. Take turns, or let Auto listen for the next voice.",
                  "Voices are AI-generated. Audio and text are sent to our speech provider for processing. Interpretations can contain mistakes.",
                ][step]
              }
            </Text>
            <View style={s.dots}>
              {[0, 1, 2, 3, 4].map((i) => (
                <View
                  key={i}
                  style={[
                    s.dot,
                    i === step && { backgroundColor: c.iris, width: 24 },
                  ]}
                />
              ))}
            </View>
            <Button
              title={
                step === 4 ? "Start your first conversation" : "Continue →"
              }
              onPress={() => {
                if (step < 4) setStep(step + 1);
                else
                  void vault
                    .set("onboarded", "yes")
                    .then(() => setScreen("setup"));
              }}
            />
            <Button
              quiet
              title="Skip introduction"
              onPress={() =>
                void vault.set("onboarded", "yes").then(() => setScreen("home"))
              }
            />
          </LinearGradient>
        ) : null}
        {screen === "home" ? (
          <ScrollView contentContainerStyle={s.content}>
            <View style={s.header}>
              <Text style={s.logo}>speakira</Text>
              <Button
                quiet
                title="Settings"
                onPress={() => {setSettingsReturn("home");setScreen("settings");}}
              />
            </View>
            <Text style={s.eyebrow}>YOUR AI INTERPRETER</Text>
            {billingAccess?<Text style={s.notice}>Using {billingAccess.account.name} · {billingAccess.account.kind==='business'?'Business shared device':'Personal account'}</Text>:null}
            <Text style={s.hero}>{"Strangers, until\nyou say hello."}</Text>
            <Text style={s.body}>Talk to anyone. Be understood.</Text>
            <Image resizeMode="contain" source={require('../../assets/speakira-shared-journey.jpg')} style={s.homePhoto} accessibilityLabel="Two women sharing a friendly café conversation with one phone" />
            <Text style={s.caption}>One conversation. One shared phone.</Text>
            <View style={s.row}>
              <Text style={s.smallTitle}>{language(pair[0]).name}</Text>
              <Text style={s.back}>⇄</Text>
              <Text style={s.smallTitle}>{language(pair[1]).name}</Text>
            </View>
            <Button
              title="Start conversation →"
              onPress={() => setScreen("setup")}
            />
            <View style={s.row}>
              {["Everyday", "Travel", "Business"].map((m) => (
                <Pressable
                  accessibilityRole="button"
                  key={m}
                  style={[s.chip, mode === m && s.selected]}
                  onPress={() => {
                    setMode(m);
                    setScreen("setup");
                  }}
                >
                  <Text style={s.chipText}>{m}</Text>
                </Pressable>
              ))}
            </View>
            <Button
              quiet
              title={`Saved conversations · ${history.length}`}
              onPress={() => setScreen("history")}
            />
            <Button quiet title="Personal plans & usage" onPress={() => setScreen('subscription')} />
            <Button quiet title="Speakira Business · Front-desk workspace" onPress={() => setScreen('business')} />
            <Text style={s.caption}>Real people. Real connection.</Text>
          </ScrollView>
        ) : null}
        {screen === "setup" ? (
          <ScrollView contentContainerStyle={s.content}>
            {header("A new conversation")}
            <Text style={s.hero}>{"Who are you\nspeaking with?"}</Text>
            <Text style={s.body}>Two languages. One phone between you.</Text>
            {pair.map((code, i) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  i ? "Choose their language" : "Choose your language"
                }
                key={i}
                style={[
                  s.languageCard,
                  { backgroundColor: i ? c.apricot : c.pale },
                ]}
                onPress={() => {
                  setSearch("");
                  setPicker(i);
                }}
              >
                <Text style={s.eyebrow}>
                  {i ? "THEIR LANGUAGE" : "YOUR LANGUAGE"}
                </Text>
                <Text style={s.title}>
                  {language(code).name} <Text style={{ color: c.iris }}>⌄</Text>
                </Text>
                <Text style={s.body}>{language(code).native}</Text>
              </Pressable>
            ))}
            <Button
              quiet
              title="⇄ Swap languages"
              onPress={() => setPair([pair[1], pair[0]])}
            />
            <Text style={s.eyebrow}>CONVERSATION MODE</Text>
            <View style={s.wrap}>
              {modes.map((m) => (
                <Pressable
                  key={m}
                  style={[s.chip, mode === m && s.selected]}
                  onPress={() => setMode(m)}
                >
                  <Text style={s.chipText}>{m}</Text>
                </Pressable>
              ))}
            </View>
            {mode === "Emergency" ? (
              <Text style={s.notice}>
                For urgent help, contact local emergency services. Speakira can
                make mistakes and cannot replace a qualified interpreter.
              </Text>
            ) : null}
            <Button title="Start talking →" onPress={() => void enter()} />
            <Text style={s.caption}>
              57 speech-output languages. Recognition quality varies; test before relying on it.
            </Text>
          </ScrollView>
        ) : null}
        {screen === "conversation" ? (
          <View style={s.conversation}>
            {header("Face to face")}
            {billingAccess?.account.kind==='business'?<Button quiet title="New visitor · clear conversation" onPress={()=>void pause().then(()=>{setTurns([]);setText('');setEditing(null);setStatus('Ready for a new visitor');})}/>:null}
            <View
              style={[
                s.speaker,
                { backgroundColor: c.apricot },
                flip && { transform: [{ rotate: "180deg" }] },
              ]}
            >
              <Text style={s.eyebrow}>
                {language(pair[1]).native.toUpperCase()}
              </Text>
              <ScrollView style={{ flex: 1 }}>
                <Text style={s.translation}>
                  {latest
                    ? latest.target === pair[1]
                      ? latest.translation
                      : latest.original
                    : "Your side.\nYour language."}
                </Text>
                <Text style={s.caption}>
                  {latest && latest.target === pair[1]
                    ? latest.original
                    : "Speak naturally. Take your time."}
                </Text>
              </ScrollView>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Speak ${language(pair[1]).name}`}
                disabled={working || playing}
                onPressIn={() => {
                  if (hold) {
                    held.current = true;
                    void begin(pair[1]);
                  }
                }}
                onPressOut={() => {
                  if (hold) {
                    held.current = false;
                    void finish();
                  }
                }}
                onPress={() => {
                  if (!hold)
                    void (recording.isRecording ? finish() : begin(pair[1]));
                }}
                style={s.mic}
              >
                <Text style={s.micText}>
                  {recording.isRecording ? "■" : "●"}
                </Text>
                <Text style={s.chipText}>
                  {recording.isRecording ? "Tap to interpret" : hold ? "Hold to speak" : "Tap to speak"}
                </Text>
              </Pressable>
            </View>
            <View style={s.divider}>
              <Text accessibilityLiveRegion="polite" style={s.status}>
                {status}
              </Text>
              <Switch
                accessibilityLabel="Automatic conversation"
                value={auto}
                onValueChange={(v) => {
                  autoRef.current = v;
                  setAuto(v);
                  if (v) void begin("auto");
                  else void pause();
                }}
              />
              <Text style={s.caption}>Auto</Text>
              {!connected ? <Pressable accessibilityRole="button" onPress={()=>{setSettingsReturn("conversation");setScreen("settings");}}><Text style={[s.caption,{color:c.iris,fontWeight:"700"}]}>Connect</Text></Pressable> : null}
            </View>
            <View style={[s.speaker, { backgroundColor: c.pale }]}>
              <Text style={s.eyebrow}>
                {language(pair[0]).native.toUpperCase()}
              </Text>
              <ScrollView style={{ flex: 1 }}>
                <Text style={s.translation}>
                  {latest
                    ? latest.target === pair[0]
                      ? latest.translation
                      : latest.original
                    : "Say hello.\nWe’ll help from there."}
                </Text>
                <Text style={s.caption}>
                  {latest && latest.target === pair[0]
                    ? latest.original
                    : "Your voice opens the conversation."}
                </Text>
              </ScrollView>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Speak ${language(pair[0]).name}`}
                disabled={working || playing}
                onPressIn={() => {
                  if (hold) {
                    held.current = true;
                    void begin(pair[0]);
                  }
                }}
                onPressOut={() => {
                  if (hold) {
                    held.current = false;
                    void finish();
                  }
                }}
                onPress={() => {
                  if (!hold)
                    void (recording.isRecording ? finish() : begin(pair[0]));
                }}
                style={[s.mic, { backgroundColor: c.white }]}
              >
                <Text style={s.micText}>
                  {recording.isRecording ? "■" : "●"}
                </Text>
                <Text style={s.chipText}>
                  {hold ? "Hold to speak" : "Tap to speak"}
                </Text>
              </Pressable>
            </View>
            <View style={s.row}>
              <Button
                quiet
                title="Phrases"
                onPress={() => {
                  void pause();
                  setSheet("phrases");
                }}
              />
              <Button quiet title="Pause" onPress={() => void pause()} />
              <Button
                quiet
                title="Transcript"
                onPress={() => {
                  void pause();
                  setSheet("transcript");
                }}
              />
            </View>
          </View>
        ) : null}
        {screen === "settings" ? (
          <ScrollView contentContainerStyle={s.content}>
            {header("Settings", settingsReturn)}
            <ModuleAvailability />
            <Text style={s.hero}>Make it yours.</Text>
            <Button quiet title="Business account & subscription" onPress={() => setScreen('business')} />
            <Button quiet title="Personal account & subscription" onPress={() => setScreen('subscription')} />
            {__DEV__ ? <>
            <Text style={s.title}>Test connection</Text>
            <Text style={s.body}>
              {localDeviceTest ? "The local Expo Go service connects automatically on your private Wi-Fi. Your OpenAI key stays on the server." : "Enter your Speakira backend address and tester access code. Your OpenAI key stays on the server."}
            </Text>
            <TextInput
              accessibilityLabel="Backend URL"
              placeholder="https://your-speakira-backend"
              value={base}
              onChangeText={(v) => {
                setBase(v);
                setConnected(false);
              }}
              autoCapitalize="none"
              style={s.input}
            />
            {!localDeviceTest ? <TextInput
              accessibilityLabel="Tester access code"
              placeholder="Tester access code"
              secureTextEntry
              value={access}
              onChangeText={setAccess}
              style={s.input}
            /> : null}
            <Button
              title={connected ? "Reconnect securely" : localDeviceTest ? "Connect to local test service" : "Connect securely"}
              disabled={working || !base || (!localDeviceTest && !access)}
              onPress={() => {if(localDeviceTest)void provisionDeviceSession().catch(e=>setError((e as Error).message));else void connect();}}
            />
            </> : null}
            <View style={s.setting}>
              <Text style={s.body}>Face their side toward them</Text>
              <Switch value={flip} onValueChange={setFlip} />
            </View>
            <View style={s.setting}>
              <Text style={s.body}>Hold to speak</Text>
              <Switch value={hold} onValueChange={setHold} />
            </View>
            <Text style={s.title}>Privacy & understanding</Text>
            <Text style={s.body}>
              AI-generated voices read translations aloud. Interpretations may
              contain errors. Confirm important names, numbers and instructions.
              Use qualified interpreters for medical, legal and other
              high-stakes decisions.
            </Text>
            <Text style={s.body}>
              Recordings go to your configured backend and OpenAI for
              processing. Speakira deletes temporary device recordings after
              sending. Live text and playback are kept temporarily in server
              memory; saved transcripts stay in this phone’s secure storage.
              Provider retention follows your OpenAI account’s data controls.
            </Text>
            <Button
              quiet
              title="Review OpenAI data controls"
              onPress={() =>
                void Linking.openURL(
                  "https://platform.openai.com/docs/guides/your-data",
                )
              }
            />
            <Button
              quiet
              title="Delete this workspace’s saved conversations"
              onPress={() => {
                const key=historyKey;if(!key)return;
                void vault.remove(key).then(() => {if(activeHistoryKey.current===key)setHistory([]);}).catch(()=>setError('Saved conversations could not be deleted.'));
              }}
            />
            <Button
              quiet
              title="Disconnect and clear server session"
              onPress={() => {
                void request(
                  base,
                  "/session",
                  undefined,
                  token,
                  undefined,
                  "DELETE",
                )
                  .then(async () => {
                    setConnected(false);
                    setToken("");
                    await vault.remove("token");
                  })
                  .catch((e) => setError(e.message));
              }}
            />
            <Text style={s.caption}>
              Business accounts and subscriptions are available through the
              Business account screen once store products are configured.
            </Text>
          </ScrollView>
        ) : null}
        {screen === "history" ? (
          <ScrollView contentContainerStyle={s.content}>
            {header("Saved conversations")}
            <Text style={s.hero}>{"Words worth\nkeeping."}</Text>
            {!history.length ? (
              <Text style={s.body}>
                Save a transcript after a conversation to find it here. Nothing
                is saved automatically.
              </Text>
            ) : (
              history.map((h) => (
                <View key={h.id} style={s.languageCard}>
                  <Text style={s.title}>
                    {h.pair.map((x) => language(x).name).join(" ↔ ")}
                  </Text>
                  <Text style={s.caption}>{h.date}</Text>
                  {h.turns.map((t) => (
                    <View key={t.id} style={s.message}>
                      <Text style={s.body}>{t.original}</Text>
                      <Text style={s.smallTitle}>{t.translation}</Text>
                    </View>
                  ))}
                  <Button
                    quiet
                    title="Share transcript"
                    onPress={() =>
                      void Share.share({
                        message: h.turns
                          .map((t) => `${t.original}\n${t.translation}`)
                          .join("\n\n"),
                      })
                    }
                  />
                  <Button
                    quiet
                    title="Delete"
                    onPress={() => {
                      const key=historyKey;if(!key)return;
                      const next = history.filter((x) => x.id !== h.id);
                      void vault
                        .set(key, JSON.stringify(next))
                        .then(() => {if(activeHistoryKey.current===key)setHistory(next);})
                        .catch(()=>setError('Saved conversation could not be deleted.'));
                    }}
                  />
                </View>
              ))
            )}
          </ScrollView>
        ) : null}
        {!!error && (
          <View style={s.error}>
            <Text accessibilityRole="alert" style={s.errorText}>
              {error}
            </Text>
            <Pressable
              accessibilityLabel="Dismiss error"
              onPress={() => setError("")}
            >
              <Text style={s.errorText}>✕</Text>
            </Pressable>
          </View>
        )}
        <Modal
          visible={picker !== null}
          animationType="slide"
          onRequestClose={() => setPicker(null)}
        >
          <SafeAreaView style={s.safe}>
            <ScrollView contentContainerStyle={s.content}>
              <Text style={s.hero}>Choose a language.</Text>
              <TextInput
                accessibilityLabel="Search languages"
                style={s.input}
                placeholder="Search languages"
                value={search}
                onChangeText={setSearch}
              />
              {languages
                .filter((l) =>
                  (l.name + l.native)
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map((l) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={l.name}
                    key={l.code}
                    style={s.languageCard}
                    onPress={() => {
                      const next = [...pair];
                      next[picker!] = l.code;
                      setPair(next);
                      setPicker(null);
                    }}
                  >
                    <Text style={s.title}>{l.name}</Text>
                    <Text style={s.body}>{l.native}</Text>
                  </Pressable>
                ))}
              <Button quiet title="Cancel" onPress={() => setPicker(null)} />
            </ScrollView>
          </SafeAreaView>
        </Modal>
        <Modal
          visible={sheet !== null}
          animationType="slide"
          onRequestClose={() => setSheet(null)}
        >
          <SafeAreaView style={s.safe}>
            <ScrollView contentContainerStyle={s.content}>
              <Button
                quiet
                title="Back to conversation"
                onPress={() => setSheet(null)}
              />
              <Text style={s.hero}>
                {sheet === "phrases"
                  ? "Keep it\nflowing."
                  : "Your conversation."}
              </Text>
              {sheet === "phrases" && pair.includes("en")
                ? [
                    "Could you repeat that?",
                    "Please speak more slowly.",
                    "I didn’t quite understand.",
                    "Thank you for your help.",
                  ].map((p) => (
                    <Button
                      quiet
                      key={p}
                      title={p}
                      disabled={working}
                      onPress={() => {
                        void submit({ text: p, source: "en" });
                      }}
                    />
                  ))
                : turns.map((t) => (
                    <View key={t.id} style={s.message}>
                      <Text style={s.caption}>
                        {language(t.source).name} → {language(t.target).name}
                      </Text>
                      <Text style={s.body}>{t.original}</Text>
                      <Text style={s.title}>{t.translation}</Text>
                      <View style={s.wrap}>
                        <Button
                          quiet
                          title="Copy"
                          onPress={() =>
                            void Clipboard.setStringAsync(
                              `${t.original}\n${t.translation}`,
                            )
                          }
                        />
                        <Button
                          quiet
                          title="Replay"
                          disabled={!t.audio || working}
                          onPress={() =>
                            void play(t).catch((e) => setError(e.message))
                          }
                        />
                        <Button
                          quiet
                          title="Edit"
                          onPress={() => {
                            setEditing(t.id);
                            setText(t.original);
                            setTypedSource(t.source);
                          }}
                        />
                        <Button
                          quiet
                          title="Delete"
                          onPress={() => {
                            setTurns((old) => old.filter((x) => x.id !== t.id));
                            if (!billingAccess) void request(
                        base,
                        "/context",
                              undefined,
                              token,
                              undefined,
                              "DELETE",
                            ).catch((e) => setError(e.message));
                          }}
                        />
                      </View>
                    </View>
                  ))}
              <Text style={s.eyebrow}>
                {editing ? "EDIT ORIGINAL AND RETRANSLATE" : "TYPE A MESSAGE"}
              </Text>
              <View style={s.row}>
                {pair.map((code) => (
                  <Button
                    key={code}
                    quiet={typedSource !== code}
                    title={language(code).name}
                    onPress={() => setTypedSource(code)}
                  />
                ))}
              </View>
              <TextInput
                accessibilityLabel="Your message"
                maxLength={billingAccess ? 300 : undefined}
                multiline
                value={text}
                onChangeText={setText}
                style={[s.input, { minHeight: 90 }]}
                placeholder="What would you like to say?"
              />
              <Button
                title={editing ? "Retranslate" : "Interpret message"}
                disabled={!text.trim() || working}
                onPress={() => void submit({ text, source: typedSource })}
              />
              {sheet === "transcript" ? (
                <>
                  <Button
                    quiet
                    title="Save transcript on this phone"
                    disabled={!turns.length || billingAccess?.account.kind==='business'}
                    onPress={() =>
                      void save().catch((e) => setError(e.message))
                    }
                  />
                  <Button
                    quiet
                    title="Share transcript"
                    onPress={() =>
                      void Share.share({
                        message: turns
                          .map((t) => `${t.original}\n${t.translation}`)
                          .join("\n\n"),
                      })
                    }
                  />
                  <Button
                    quiet
                    title="Clear conversation"
                    onPress={() => {
                      setTurns([]);
                      if (!billingAccess) void request(
                        base,
                        "/context",
                        undefined,
                        token,
                        undefined,
                        "DELETE",
                      ).catch((e) => setError(e.message));
                    }}
                  />
                </>
              ) : null}
            </ScrollView>
          </SafeAreaView>
        </Modal>
      </View>
    </SafeAreaView>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <AppContent />
    </SafeAreaProvider>
  );
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.paper },
  app: { flex: 1, width: "100%", maxWidth: 600, alignSelf: "center" },
  content: { padding: 24, gap: 18, paddingBottom: 40 },
  onboardingPhoto: { width: "100%", height: 190, borderRadius: 24 },
  homePhoto: { width: "100%", aspectRatio: 1.5, borderRadius: 24 },
  onboarding: { flex: 1, padding: 28, justifyContent: "space-between" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  logo: { fontSize: 34, fontWeight: "800", letterSpacing: -2, color: c.ink },
  logoSmall: {
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: -1,
    color: c.iris,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.7,
    color: c.muted,
  },
  hero: {
    fontSize: 39,
    lineHeight: 44,
    letterSpacing: -1.7,
    fontWeight: "700",
    color: c.ink,
  },
  body: { fontSize: 16, lineHeight: 24, color: c.muted },
  title: { fontSize: 23, lineHeight: 30, fontWeight: "700", color: c.ink },
  smallTitle: { fontSize: 16, fontWeight: "700", color: c.ink },
  caption: { fontSize: 12, lineHeight: 18, color: c.muted },
  button: {
    backgroundColor: c.iris,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderRadius: 22,
    minHeight: 50,
    alignItems: "center",
  },
  quiet: { backgroundColor: c.pale },
  buttonText: { fontSize: 15, fontWeight: "700", color: c.white },
  orbs: { height: 190, justifyContent: "center" },
  orb: {
    width: 140,
    height: 140,
    borderRadius: 70,
    justifyContent: "center",
    alignItems: "center",
    transform: [{ rotate: "-12deg" }],
  },
  orbTwo: {
    backgroundColor: c.peach,
    position: "absolute",
    right: 0,
    bottom: 0,
    transform: [{ rotate: "12deg" }],
  },
  orbText: {
    fontSize: 38,
    fontWeight: "700",
    color: c.white,
    letterSpacing: -2,
  },
  dots: { flexDirection: "row", gap: 6, justifyContent: "center" },
  dot: { width: 7, height: 7, borderRadius: 5, backgroundColor: "#D5CEE9" },
  homeArt: {
    height: 210,
    borderRadius: 36,
    padding: 25,
    justifyContent: "center",
  },
  hello: {
    fontSize: 58,
    color: c.iris,
    fontWeight: "700",
    letterSpacing: -3,
    transform: [{ rotate: "-8deg" }],
  },
  hola: {
    fontSize: 48,
    color: "#A85D39",
    fontWeight: "700",
    textAlign: "right",
    letterSpacing: -2,
    transform: [{ rotate: "8deg" }],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    padding: 14,
    borderRadius: 18,
    backgroundColor: c.white,
    minHeight: 48,
  },
  selected: { backgroundColor: c.pale, borderWidth: 1, borderColor: c.iris },
  chipText: { fontSize: 13, fontWeight: "600", color: c.ink },
  languageCard: {
    backgroundColor: c.white,
    padding: 22,
    borderRadius: 25,
    gap: 8,
  },
  back: { fontSize: 30, color: c.iris, minWidth: 32 },
  input: {
    backgroundColor: c.white,
    borderWidth: 1,
    borderColor: "#DAD5E8",
    borderRadius: 18,
    padding: 16,
    fontSize: 16,
    color: c.ink,
  },
  setting: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  notice: {
    padding: 16,
    backgroundColor: c.apricot,
    borderRadius: 18,
    lineHeight: 22,
    color: c.ink,
  },
  conversation: { flex: 1, padding: 14, gap: 10 },
  speaker: { flex: 1, borderRadius: 30, padding: 23, gap: 10, minHeight: 160 },
  translation: {
    fontSize: 27,
    lineHeight: 34,
    fontWeight: "600",
    letterSpacing: -0.7,
    color: c.ink,
  },
  mic: {
    backgroundColor: c.white,
    borderRadius: 24,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  micText: { fontSize: 26, color: c.iris },
  divider: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  status: { fontSize: 12, fontWeight: "600", color: c.iris },
  message: { padding: 18, borderRadius: 22, backgroundColor: c.white, gap: 10 },
  error: {
    padding: 16,
    backgroundColor: "#FCE5DF",
    flexDirection: "row",
    gap: 10,
  },
  errorText: { color: "#833B2D", fontSize: 14, flexShrink: 1 },
});
