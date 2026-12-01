import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MapContainer, TileLayer, CircleMarker, Polyline, Popup } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import { Activity, ArrowDownToLine, ArrowRight, BadgeCheck, Bell, Building2, Check, CheckCircle2, ChevronRight, CircleHelp, Clock3, HeartHandshake, ImagePlus, Leaf, LogOut, MapPin, Menu, Package, Plus, Search, ShieldCheck, Truck, Utensils, X } from 'lucide-react';
import { advanceDelivery, allocateDonation, createDonation, createRequest, isDemo, loadWorkspace, photoUrl, signIn, signUp } from './lib/api';
import { supabase, supabaseReady } from './lib/supabase';
import { demoSeed, samplePartnersNotice } from './data/demo';

const kindLabels = { hotel: 'Hotel', restaurant: 'Restaurant', convention_hall: 'Convention hall', caterer: 'Caterer', corporate_cafeteria: 'Corporate cafeteria', individual: 'Individual', ngo: 'NGO', ashram: 'Ashram', orphanage: 'Orphanage / children’s home', old_age_home: 'Old-age home', community_kitchen: 'Community kitchen', shelter: 'Shelter', other: 'Other' };
const statusLabels = { available: 'Available', assigned: 'Matched', collected: 'Collected', in_transit: 'On the way', delivered: 'Received', cancelled: 'Cancelled', expired: 'Expired', open: 'Open', reserved: 'Reserved', fulfilled: 'Fulfilled', pending: 'Pending review', approved: 'Verified', rejected: 'Declined' };
const emptyWorkspace = { profile: null, organizations: [], donations: [], requests: [], allocations: [] };
const fieldDefaults = { food_name: '', description: '', food_type: 'vegetarian', quantity: '', quantity_unit: 'meals', safe_until: '', photo: null };
const requestDefaults = { food_preferences: 'any', quantity: '', quantity_unit: 'meals', needed_by: '', notes: '' };

function prettyDate(value) {
  if (!value) return 'Time not set';
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}
function remainingNeed(request, allocations) {
  const reserved = allocations.filter((a) => a.request_id === request.id && ['assigned', 'collected', 'in_transit'].includes(a.status)).reduce((sum, a) => sum + Number(a.quantity), 0);
  return Math.max(0, Number(request.quantity) - Number(request.received_quantity || 0) - reserved);
}
function totalsByUnit(rows, quantityOf, unitOf) {
  const totals = {};
  rows.forEach((row) => { const unit = unitOf(row); if (unit) totals[unit] = (totals[unit] || 0) + Number(quantityOf(row) || 0); });
  return Object.entries(totals).map(([unit, quantity]) => `${Number(quantity.toFixed(1))} ${unit}`).join(' · ') || '0 meals';
}
function currentPosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 });
  });
}

function TrackingMap({ allocation }) {
  const pickup = allocation?.donation?.organization;
  const dropoff = allocation?.request?.organization;
  const latest = allocation?.events?.filter((e) => e.latitude != null && e.longitude != null).at(-1);
  const points = [pickup && [pickup.latitude, pickup.longitude], latest && [latest.latitude, latest.longitude], dropoff && [dropoff.latitude, dropoff.longitude]].filter((p) => p && p[0] != null && p[1] != null);
  if (!points.length) return <div className="map-empty"><MapPin size={22}/><b>Location not added yet</b><span>Organizations can add map coordinates during registration. Delivery updates can share GPS when the user allows it.</span></div>;
  const center = points[points.length - 1];
  return <MapContainer center={center} zoom={12} scrollWheelZoom={false} className="tracking-map">
    <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/>
    {points.length > 1 && <Polyline positions={points} pathOptions={{ color: '#276b48', dashArray: '7 8', weight: 4 }} />}
    {pickup?.latitude != null && <CircleMarker center={[pickup.latitude, pickup.longitude]} radius={9} pathOptions={{ color: '#fff', fillColor: '#276b48', fillOpacity: 1, weight: 3 }}><Popup>Pickup · {pickup.name}</Popup></CircleMarker>}
    {dropoff?.latitude != null && <CircleMarker center={[dropoff.latitude, dropoff.longitude]} radius={9} pathOptions={{ color: '#fff', fillColor: '#e69b43', fillOpacity: 1, weight: 3 }}><Popup>Receiver · {dropoff.name}</Popup></CircleMarker>}
    {latest && <CircleMarker center={[latest.latitude, latest.longitude]} radius={7} pathOptions={{ color: '#fff', fillColor: '#427ab3', fillOpacity: 1, weight: 3 }}><Popup>Last shared location · {prettyDate(latest.recorded_at)}</Popup></CircleMarker>}
  </MapContainer>;
}

function App() {
  const [user, setUser] = useState(null);
  const [workspace, setWorkspace] = useState(emptyWorkspace);
  const [role, setRole] = useState('');
  const [tab, setTab] = useState('overview');
  const [authMode, setAuthMode] = useState('login');
  const [registerRole, setRegisterRole] = useState('donor');
  const [authForm, setAuthForm] = useState({ email: '', password: '', fullName: '', phone: '', organizationName: '', organizationKind: 'hotel', city: 'Bengaluru', address: '', latitude: '', longitude: '' });
  const [donationForm, setDonationForm] = useState(fieldDefaults);
  const [requestForm, setRequestForm] = useState(requestDefaults);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [selectedTracking, setSelectedTracking] = useState('');
  const [photoUrls, setPhotoUrls] = useState({});

  const demoPreview = isDemo;
  const ownOrg = workspace.organizations.find((o) => o.id === workspace.profile?.organization_id) || null;
  const currentRole = demoPreview ? (role || 'donor') : workspace.profile?.role || role;
  const matching = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workspace.requests.filter((r) => {
      const org = r.organization || workspace.organizations.find((o) => o.id === r.receiver_org_id);
      const remaining = remainingNeed(r, workspace.allocations);
      return ['open', 'reserved'].includes(r.status) && new Date(r.needed_by) > new Date() && remaining > 0 && (!q || `${org?.name || ''} ${org?.city || ''} ${r.food_preferences || ''}`.toLowerCase().includes(q));
    });
  }, [query, workspace]);

  async function reload(activeUser = user) {
    if (demoPreview) {
      const saved = localStorage.getItem('foodbridge-demo');
      const next = saved ? JSON.parse(saved) : structuredClone(demoSeed);
      setWorkspace(next);
      return;
    }
    if (!activeUser) return setWorkspace(emptyWorkspace);
    const next = await loadWorkspace(activeUser);
    setWorkspace(next);
    setRole(next.profile?.role || '');
    if (!selectedTracking && next.allocations?.length) setSelectedTracking(next.allocations[0].id);
    const urls = {};
    await Promise.all((next.donations || []).filter((d) => d.photo_path).map(async (d) => { urls[d.id] = await photoUrl(d.photo_path); }));
    setPhotoUrls(urls);
  }

  useEffect(() => {
    if (demoPreview) { reload(null); return undefined; }
    if (!supabaseReady) return undefined;
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user || null);
      if (data.session?.user) reload(data.session.user).catch((e) => setError(e.message));
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null);
      if (session?.user) setTimeout(() => reload(session.user).catch((e) => setError(e.message)), 0);
      else { setWorkspace(emptyWorkspace); setRole(''); }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (demoPreview || !supabaseReady || !user) return undefined;
    const channel = supabase.channel(`foodbridge:${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tracking_events' }, () => reload(user).catch((e) => setError(e.message)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'allocations' }, () => reload(user).catch((e) => setError(e.message)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'donations' }, () => reload(user).catch((e) => setError(e.message)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_requests' }, () => reload(user).catch((e) => setError(e.message)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'organizations' }, () => reload(user).catch((e) => setError(e.message)))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user]);

  useEffect(() => {
    if (message) { const timer = setTimeout(() => setMessage(''), 4500); return () => clearTimeout(timer); }
    return undefined;
  }, [message]);

  async function handleAuth(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      if (demoPreview) {
        const nextRole = registerRole;
        setRole(nextRole);
        setWorkspace({ ...structuredClone(demoSeed), profile: { user_id: 'demo', role: nextRole, organization_id: nextRole === 'donor' ? 'demo-hotel' : 'sample-1' } });
        setMessage(`Demo ${nextRole} workspace opened. Demo information is synthetic and stays in this browser.`);
      } else if (authMode === 'signup') {
        const result = await signUp({ email: authForm.email, password: authForm.password, role: registerRole, organizationName: authForm.organizationName, organizationKind: authForm.organizationKind, city: authForm.city, address: authForm.address, fullName: authForm.fullName, phone: authForm.phone, latitude: authForm.latitude, longitude: authForm.longitude });
        if (!result.session) setMessage('Check your email to confirm your account, then sign in. Your organization will need admin verification before it can match food.');
        else setMessage('Account created. Your organization is pending verification.');
      } else {
        const result = await signIn(authForm.email, authForm.password);
        setUser(result.user);
        await reload(result.user);
        setTab('overview');
      }
    } catch (e) { setError(e.message || 'Unable to complete the request.'); }
    finally { setBusy(false); }
  }

  async function logout() {
    if (demoPreview) { setRole(''); setWorkspace(emptyWorkspace); setTab('overview'); return; }
    await supabase.auth.signOut();
  }

  async function submitDonation(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (demoPreview) throw new Error('Demo mode is read-only. Use demo data to explore matching and tracking; sign up to publish real listings.');
      if (!ownOrg || ownOrg.verification_status !== 'approved') throw new Error('Your organization must be verified before publishing a listing.');
      await createDonation(user, ownOrg.id, donationForm);
      setDonationForm(fieldDefaults); await reload(); setTab('donations'); setMessage('Food listing published.');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function submitRequest(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (demoPreview) throw new Error('Demo mode is read-only. Sign up as a receiver to submit a real food request.');
      if (!ownOrg || ownOrg.verification_status !== 'approved') throw new Error('Your organization must be verified before matching food. You can still save a request after your verification is approved.');
      await createRequest(ownOrg.id, requestForm);
      setRequestForm(requestDefaults); await reload(); setTab('requests'); setMessage('Food requirement published for donor matching.');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function matchDonation(donationId, requestId) {
    setBusy(true); setError('');
    try {
      if (demoPreview) throw new Error('Matching in preview is illustrative. Sign in to reserve a real donation.');
      const result = await allocateDonation(donationId, requestId);
      await reload(); setTab('donations'); setMessage(`${result.allocated_quantity} meals reserved. ${result.surplus_quantity} surplus meals remain available.`);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function updateDelivery(allocationId, nextStatus) {
    setBusy(true); setError('');
    try {
      if (demoPreview) throw new Error('Demo tracking is illustrative. Sign in to record real delivery events.');
      const position = await currentPosition();
      await advanceDelivery(allocationId, nextStatus, position);
      await reload(); setMessage(position ? 'Delivery update saved with your shared location.' : 'Delivery update saved. No location was shared.');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function reviewOrganization(orgId, approved) {
    setBusy(true); setError('');
    try {
      if (demoPreview) throw new Error('Admin verification requires a real administrator account.');
      const { verifyOrganization } = await import('./lib/api');
      await verifyOrganization(orgId, approved); await reload(); setMessage(approved ? 'Organization verified.' : 'Organization declined.');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  const navItems = currentRole === 'admin'
    ? [['overview','Overview',Activity],['organizations','Organizations',Building2],['donations','Donations',Package],['requests','Requests',Utensils],['tracking','Deliveries',Truck]]
    : currentRole === 'donor'
      ? [['overview','Overview',Activity],['requests','Find a receiver',HeartHandshake],['new','List food',Plus],['donations','My listings',Package],['tracking','Track deliveries',Truck]]
      : [['overview','Overview',Activity],['requests','My requests',Utensils],['donations','Available food',Package],['tracking','Track deliveries',Truck]];

  if ((demoPreview && !role) || (!demoPreview && !user)) return <AuthScreen {...{authMode,setAuthMode,registerRole,setRegisterRole,authForm,setAuthForm,handleAuth,busy,error,message,configured:supabaseReady,demoPreview}}/>;
  const titleMap = { overview: 'Overview', organizations: 'Organizations', donations: currentRole === 'donor' ? 'My food listings' : currentRole === 'receiver' ? 'Available food' : 'Donations', requests: currentRole === 'donor' ? 'Receiver requests' : currentRole === 'receiver' ? 'My food requests' : 'Food requests', tracking: 'Delivery tracking', new: 'List surplus food' };
  const totalListed = totalsByUnit(workspace.donations, (d) => d.quantity, (d) => d.quantity_unit);
  const delivered = totalsByUnit(workspace.allocations.filter((a) => a.status === 'delivered'), (a) => a.quantity, (a) => a.donation?.quantity_unit);
  const openRequests = workspace.requests.filter((r) => ['open','reserved'].includes(r.status));
  const activeAllocations = workspace.allocations.filter((a) => !['delivered','cancelled'].includes(a.status));
  const orgName = ownOrg?.name || (currentRole === 'admin' ? 'FoodBridge operations' : 'FoodBridge demo');
  const selectedAllocation = workspace.allocations.find((a) => a.id === selectedTracking) || workspace.allocations[0];

  return <div className="app-frame">
    <aside className={`sidebar ${mobileOpen ? 'is-open' : ''}`}>
      <a className="brand" href="#home" onClick={(e) => {e.preventDefault();setTab('overview')}}><span className="brand-mark"><Leaf size={19}/></span><span><b>FoodBridge</b><small>Good food, shared well</small></span><button className="icon-button mobile-close" onClick={(e) => {e.preventDefault();setMobileOpen(false)}}><X size={18}/></button></a>
      <div className="org-switch"><span className="org-avatar">{orgName.slice(0,1)}</span><span><b>{orgName}</b><small>{currentRole === 'admin' ? 'Private admin workspace' : kindLabels[ownOrg?.kind] || (demoPreview ? 'Demo workspace' : currentRole)}</small></span><ChevronRight size={15}/></div>
      <div className="side-label">WORKSPACE</div>
      <nav className="side-nav">{navItems.map(([id, label, Icon]) => <button key={id} className={tab === id ? 'selected' : ''} onClick={() => {setTab(id);setMobileOpen(false)}}><Icon size={17}/><span>{label}</span>{id === 'tracking' && activeAllocations.length > 0 && <i>{activeAllocations.length}</i>}</button>)}</nav>
      <div className="side-foot"><div className="safety-hint"><ShieldCheck size={17}/><div><b>Safe handoffs</b><span>Share food handled safely and within its collection window.</span></div></div><button className="user-line" onClick={logout}><span className="user-avatar">{currentRole === 'admin' ? 'A' : currentRole === 'receiver' ? 'R' : 'D'}</span><span><b>{workspace.profile?.full_name || orgName}</b><small>{currentRole === 'admin' ? 'Administrator' : kindLabels[ownOrg?.kind] || currentRole}</small></span><LogOut size={16}/></button></div>
    </aside>
    {mobileOpen && <button className="scrim" aria-label="Close menu" onClick={() => setMobileOpen(false)}/>}
    <main className="main-area">
      <header className="topbar"><button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)}><Menu size={19}/></button><div><p className="crumb">FoodBridge <span>/</span> {currentRole === 'admin' ? 'Admin' : currentRole === 'receiver' ? 'Receiver' : 'Donor'}</p><h1>{titleMap[tab] || 'Overview'}</h1></div><div className="topbar-right"><span className={demoPreview ? 'mode-pill demo' : 'mode-pill'}>{demoPreview ? 'DEMO PREVIEW' : 'SECURE SESSION'}</span><button className="icon-button notification"><Bell size={18}/></button><span className="top-avatar">{currentRole === 'admin' ? 'A' : currentRole === 'receiver' ? 'R' : 'D'}</span></div></header>
      <div className="page-content">
        {demoPreview && <div className="notice-banner"><CircleHelp size={17}/><span>{samplePartnersNotice} Demo preview has no real account or location data.</span></div>}
        {!demoPreview && ownOrg?.verification_status === 'pending' && <div className="notice-banner warning"><Clock3 size={17}/><span>Your organization is under review. You can browse the app; publishing and matching activate after admin verification.</span></div>}
        {!demoPreview && ownOrg?.verification_status === 'rejected' && <div className="notice-banner warning"><CircleHelp size={17}/><span>Your organization was not approved. Contact FoodBridge support to update your details.</span></div>}
        {tab === 'overview' && currentRole === 'admin' && <AdminOverview {...{workspace,openRequests,totalListed,delivered,reviewOrganization,busy}}/>}
        {tab === 'overview' && currentRole === 'donor' && <DonorOverview {...{workspace,ownOrg,openRequests,totalListed,delivered,setTab}}/>}
        {tab === 'overview' && currentRole === 'receiver' && <ReceiverOverview {...{workspace,ownOrg,openRequests,delivered,setTab}}/>}
        {tab === 'organizations' && currentRole === 'admin' && <OrganizationsView {...{workspace,reviewOrganization,busy}}/>}
        {tab === 'new' && currentRole === 'donor' && <DonationForm {...{donationForm,setDonationForm,submitDonation,busy,ownOrg}}/>}
        {tab === 'requests' && currentRole === 'donor' && <DonorRequests {...{matching,workspace,query,setQuery,matchDonation,busy,ownOrg}}/>}
        {tab === 'requests' && (currentRole === 'receiver' || currentRole === 'admin') && <RequestView {...{workspace,ownOrg,currentRole,setTab}}/>}
        {tab === 'donations' && <DonationView {...{workspace,currentRole,ownOrg,photoUrls,matchDonation,busy,setTab}}/>}
        {tab === 'tracking' && <TrackingView {...{workspace,currentRole,selectedAllocation,setSelectedTracking,updateDelivery,busy}}/>}
      </div>
    </main>
    {message && <div className="toast good"><CheckCircle2 size={17}/>{message}<button onClick={() => setMessage('')}><X size={14}/></button></div>}
    {error && <div className="toast bad"><CircleHelp size={17}/>{error}<button onClick={() => setError('')}><X size={14}/></button></div>}
  </div>;
}

function AuthScreen({ authMode,setAuthMode,registerRole,setRegisterRole,authForm,setAuthForm,handleAuth,busy,error,message,configured,demoPreview }) {
  const [showPassword, setShowPassword] = useState(false);
  const set = (key) => (e) => setAuthForm((v) => ({ ...v, [key]: e.target.value }));
  const donorKinds = ['hotel','restaurant','convention_hall','caterer','corporate_cafeteria','individual','other'];
  const receiverKinds = ['ngo','ashram','orphanage','old_age_home','community_kitchen','shelter','other'];
  return <div className="auth-page">
    <header className="public-nav"><a className="brand" href="#"><span className="brand-mark"><Leaf size={19}/></span><span><b>FoodBridge</b><small>Good food, shared well</small></span></a><a href="#how-it-works" className="nav-link">How it works</a><a href="https://github.com/Tejakm94/FoodBridge" className="nav-link" target="_blank" rel="noreferrer">About</a><button className="small-outline" onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}>{authMode === 'login' ? 'Create account' : 'Sign in'} <ArrowRight size={14}/></button></header>
    <div className="auth-layout"><section className="hero-copy"><span className="overline"><i/> KARNAṬAKA FOOD RESCUE NETWORK</span><h1>Good food should<br/>find a <em>good home.</em></h1><p>FoodBridge brings surplus from hotels, restaurants and events to ashrams, NGOs and community kitchens. Share what you have. Meet a verified need.</p><div className="hero-facts"><div><span>01</span><b>List surplus food</b><small>Quantity, safe-by time and a photo</small></div><div><span>02</span><b>Match actual needs</b><small>Requests show quantity still needed</small></div><div><span>03</span><b>Confirm delivery</b><small>Both sides can follow the handoff</small></div></div><div className="privacy-line"><ShieldCheck size={16}/> Private accounts. Admin operations stay protected.</div></section>
      <section className="auth-card"><div className="auth-tabs"><button className={authMode === 'login' ? 'active' : ''} onClick={() => setAuthMode('login')}>Sign in</button><button className={authMode === 'signup' ? 'active' : ''} onClick={() => setAuthMode('signup')}>Create account</button></div>
        <h2>{authMode === 'login' ? 'Welcome back' : 'Join FoodBridge'}</h2><p>{authMode === 'login' ? 'Sign in to your organisation workspace.' : 'Register your organisation to join the network.'}</p>
        {(demoPreview || authMode === 'signup') && <div className="role-toggle"><button type="button" className={registerRole === 'donor' ? 'active' : ''} onClick={() => {setRegisterRole('donor');setAuthForm((v)=>({...v,organizationKind:'hotel'}))}}><Utensils size={15}/> Donor</button><button type="button" className={registerRole === 'receiver' ? 'active' : ''} onClick={() => {setRegisterRole('receiver');setAuthForm((v)=>({...v,organizationKind:'ngo'}))}}><HeartHandshake size={15}/> Receiver</button></div>}
        {demoPreview ? <form className="form-stack" onSubmit={handleAuth}><div className="demo-choice"><div className="demo-art"><Leaf size={24}/></div><b>Explore with synthetic sample data</b><p>No account is created. This preview runs in your browser and cannot change real listings or deliveries.</p><button className="button primary full-button" disabled={busy}>{busy?'Opening…':`Enter ${registerRole} preview`} <ArrowRight size={16}/></button></div></form> : <form className="form-stack" onSubmit={handleAuth}>
          {authMode === 'signup' && <>
            <label>Your name<input required autoComplete="name" value={authForm.fullName} onChange={set('fullName')} placeholder="Full name"/></label>
            <label>Organisation name<input required autoComplete="organization" value={authForm.organizationName} onChange={set('organizationName')} placeholder="Hotel, NGO, ashram…"/></label>
            <label>Organisation type<select value={authForm.organizationKind} onChange={set('organizationKind')}>{(registerRole === 'donor' ? donorKinds : receiverKinds).map((k) => <option key={k} value={k}>{kindLabels[k]}</option>)}</select></label>
            <div className="split-fields"><label>City<input required value={authForm.city} onChange={set('city')} placeholder="Bengaluru"/></label><label>Contact phone<input required autoComplete="tel" value={authForm.phone} onChange={set('phone')} placeholder="+91…"/></label></div>
            <label>Organisation address<input required value={authForm.address} onChange={set('address')} placeholder="Street, area, city"/></label>
            <div className="split-fields"><label>Latitude (optional)<input type="number" step="any" value={authForm.latitude} onChange={set('latitude')} placeholder="12.9716"/></label><label>Longitude (optional)<input type="number" step="any" value={authForm.longitude} onChange={set('longitude')} placeholder="77.5946"/></label></div>
          </>}
          <label>Email address<input required type="email" autoComplete="email" value={authForm.email} onChange={set('email')} placeholder="name@organisation.org"/></label>
          <label>Password<input required minLength="8" type={showPassword ? 'text' : 'password'} autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} value={authForm.password} onChange={set('password')} placeholder="At least 8 characters"/></label>
          {authMode === 'signup' && <div className="small-disclaimer"><ShieldCheck size={15}/> New organisations are reviewed by FoodBridge admin before they can publish, match or receive donations.</div>}
          {error && <div className="inline-error">{error}</div>}{message && <div className="inline-success">{message}</div>}
          {!configured && !isDemo && <div className="inline-error">Authentication is not configured yet. Add the Supabase URL and publishable key in the Vercel project settings.</div>}
          <button className="button primary full-button" disabled={busy || (!configured && !isDemo)}>{busy ? 'Please wait…' : authMode === 'login' ? 'Sign in' : 'Create account'} <ArrowRight size={16}/></button>
        </form>}
        <div className="admin-note"><ShieldCheck size={15}/><span>Admin accounts are assigned by FoodBridge operations. Admin access is never offered as public self-registration.</span></div>
      </section>
    </div>
    <section className="how-section" id="how-it-works"><div className="section-kicker">A BETTER WAY TO REDIRECT GOOD FOOD</div><h2>Surplus to shared table</h2><div className="how-grid"><div><span>01</span><b>Donor posts a safe listing</b><p>Food type, amount, photo and the time it must be collected by.</p></div><div><span>02</span><b>Receiver posts a real request</b><p>Donors see what is still needed and choose a request the listing can fully cover.</p></div><div><span>03</span><b>Both sides confirm handoff</b><p>Follow pickup, transit and receiver confirmation with a timestamped event log.</p></div></div></section>
    <footer className="public-footer"><span>© {new Date().getFullYear()} FoodBridge · Karnataka</span><span>Partner organisations are verified before matching begins.</span></footer>
    <a className="demo-link" href="?demo=1">Explore synthetic demo data</a>
  </div>;
}

function StatCard({ label, value, detail, icon: Icon }) { return <article className="stat-card"><div className="stat-icon"><Icon size={18}/></div><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>; }
function SectionHeader({ eyebrow, title, description, action }) { return <div className="section-header"><div><span className="section-kicker">{eyebrow}</span><h2>{title}</h2><p>{description}</p></div>{action}</div>; }
function AdminOverview({ workspace,openRequests,totalListed,delivered,reviewOrganization,busy }) {
  const donors = workspace.organizations.filter((o) => o.organization_type === 'donor');
  const receivers = workspace.organizations.filter((o) => o.organization_type === 'receiver');
  const pending = workspace.organizations.filter((o) => o.verification_status === 'pending');
  return <><SectionHeader eyebrow="PRIVATE OPERATIONS" title="Network at a glance" description="Organisation review, donor activity and receiver-confirmed deliveries."/><div className="stats-grid"><StatCard label="Registered donors" value={donors.length} detail="Organisation profiles" icon={Building2}/><StatCard label="Receiver organisations" value={receivers.length} detail="NGOs, ashrams and community partners" icon={HeartHandshake}/><StatCard label="Food listed" value={`${totalListed.toLocaleString()} units`} detail="Meals and food quantities" icon={Package}/><StatCard label="Received & confirmed" value={`${delivered.toLocaleString()} units`} detail="Confirmed by receiver" icon={CheckCircle2}/></div>
    <div className="dashboard-grid"><section className="panel"><SectionHeader eyebrow="REVIEW QUEUE" title="Organisation checks" description="Approve only after confirming identity, address and food handling capacity."/><div className="review-list">{pending.length ? pending.map((o) => <div className="review-row" key={o.id}><div className="org-initial">{o.name?.slice(0,1)}</div><div className="review-main"><b>{o.name}</b><span>{kindLabels[o.kind] || o.kind} · {o.city}</span></div><span className="badge pending">Pending</span><button className="button tiny primary" disabled={busy} onClick={() => reviewOrganization(o.id,true)}>Verify</button><button className="button tiny plain" disabled={busy} onClick={() => reviewOrganization(o.id,false)}>Decline</button></div>) : <Empty icon={BadgeCheck} title="Review queue is clear" text="New organizations will appear here."/>}</div></section>
    <section className="panel"><SectionHeader eyebrow="LIVE NETWORK" title="Open receiver needs" description="Requests waiting for suitable food donations."/><div className="mini-list">{openRequests.slice(0,5).map((r) => <div className="mini-row" key={r.id}><span className="mini-icon"><Utensils size={16}/></span><span><b>{r.organization?.name || 'Receiver organisation'}</b><small>{r.organization?.city} · {prettyDate(r.needed_by)}</small></span><strong>{remainingNeed(r,workspace.allocations)} {r.quantity_unit}</strong></div>)}{!openRequests.length && <Empty icon={CheckCircle2} title="No open requests" text="Receiver needs will appear here."/>}</div></section></div></>;
}
function DonorOverview({ workspace,ownOrg,openRequests,totalListed,setTab }) {
  const available = workspace.donations.filter((d) => d.donor_org_id === ownOrg?.id && d.status === 'available').length;
  const deliveries = workspace.allocations.filter((a) => a.donation?.donor_org_id === ownOrg?.id);
  return <><SectionHeader eyebrow="DONOR WORKSPACE" title={`Good to see you${ownOrg?.name ? `, ${ownOrg.name}` : ''}.`} description="Post surplus food and match it to an approved receiver's outstanding request." action={<button className="button primary" onClick={() => setTab('new')}><Plus size={16}/> List surplus food</button>}/><div className="stats-grid"><StatCard label="Your listings" value={workspace.donations.filter((d) => d.donor_org_id === ownOrg?.id).length} detail="Food shared from this account" icon={Package}/><StatCard label="Available to match" value={available} detail="Still waiting for a receiver" icon={Clock3}/><StatCard label="Receiver needs" value={openRequests.length} detail="Approved organisations only" icon={HeartHandshake}/><StatCard label="Handoffs started" value={deliveries.length} detail="Track collection to receipt" icon={Truck}/></div><div className="panel"><SectionHeader eyebrow="NEARBY NEEDS" title="Requests donors can fulfil" description="A listing must cover the receiver's remaining request and match its unit." action={<button className="link-button" onClick={() => setTab('requests')}>Browse requests <ArrowRight size={14}/></button>}/><div className="mini-list">{openRequests.slice(0,4).map((r) => <div className="mini-row" key={r.id}><span className="mini-icon"><HeartHandshake size={16}/></span><span><b>{r.organization?.name || 'Receiver'}</b><small>{r.organization?.city} · still needs {remainingNeed(r,workspace.allocations)} {r.quantity_unit}</small></span><span className="badge pending">{isDemo ? 'Sample need' : 'Approved'}</span></div>)}{!openRequests.length && <Empty icon={Search} title="No receiver requests yet" text="Try again later or check your search area."/>}</div></div></>;
}
function ReceiverOverview({ workspace,ownOrg,openRequests,delivered,setTab }) {
  const ownRequests = workspace.requests.filter((r) => r.receiver_org_id === ownOrg?.id);
  const received = totalsByUnit(ownRequests, (r) => r.received_quantity, (r) => r.quantity_unit);
  const stillNeeded = totalsByUnit(ownRequests, (r) => remainingNeed(r,workspace.allocations), (r) => r.quantity_unit);
  return <><SectionHeader eyebrow="RECEIVER WORKSPACE" title={`Welcome${ownOrg?.name ? `, ${ownOrg.name}` : ''}.`} description="Post what you need and confirm every delivery when it arrives." action={<button className="button primary" onClick={() => setTab('requests')}><Plus size={16}/> Post food need</button>}/><div className="stats-grid"><StatCard label="Your open requests" value={ownRequests.filter((r) => ['open','reserved'].includes(r.status)).length} detail="Visible to approved donors" icon={Utensils}/><StatCard label="Still needed" value={stillNeeded} detail="Across active requests" icon={HeartHandshake}/><StatCard label="Confirmed received" value={received} detail="Receiver-confirmed donations" icon={CheckCircle2}/><StatCard label="Active handoffs" value={workspace.allocations.filter((a) => a.request?.receiver_org_id === ownOrg?.id && !['delivered','cancelled'].includes(a.status)).length} detail="On the way to your organisation" icon={Truck}/></div><div className="panel"><SectionHeader eyebrow="AVAILABLE FOOD" title="Food listings near your network" description="Post a request and donors can match suitable food to your need." action={<button className="link-button" onClick={() => setTab('donations')}>See listings <ArrowRight size={14}/></button>}/><DonationCards donations={workspace.donations.filter((d) => d.status === 'available' && new Date(d.safe_until) > new Date())} role="receiver"/></div></>;
}
function OrganizationsView({ workspace,reviewOrganization,busy }) {
  return <><SectionHeader eyebrow="PRIVATE OPERATIONS" title="Organisation directory" description="Registered organizations are visible to other FoodBridge accounts after onboarding review."/><div className="org-grid">{workspace.organizations.map((o) => <article className="org-card" key={o.id}><div className="org-card-top"><div className="org-initial">{o.name?.slice(0,1)}</div><span className={`badge ${o.verification_status === 'approved' ? 'good' : o.verification_status === 'rejected' ? 'bad' : 'pending'}`}>{statusLabels[o.verification_status]}</span></div><h3>{o.name}</h3><p>{kindLabels[o.kind] || o.kind}</p><span className="org-location"><MapPin size={14}/>{o.city} · {o.address}</span>{o.contact && <small className="org-contact">{o.contact.full_name} · {o.contact.phone}</small>}{o.verification_status === 'pending' && <div className="org-actions"><button className="button tiny primary" disabled={busy} onClick={() => reviewOrganization(o.id,true)}>Approve organisation</button><button className="button tiny plain" disabled={busy} onClick={() => reviewOrganization(o.id,false)}>Decline</button></div>}</article>)}{!workspace.organizations.length && <Empty icon={Building2} title="No organisations yet" text="New signups will be listed here for review."/>}</div></>;
}
function DonationForm({ donationForm,setDonationForm,submitDonation,busy,ownOrg }) {
  const set = (k) => (e) => setDonationForm((v) => ({ ...v, [k]: e.target.value }));
  const photo = (e) => setDonationForm((v) => ({ ...v, photo: e.target.files?.[0] || null }));
  return <><SectionHeader eyebrow="DONOR WORKSPACE" title="List surplus food" description="Give receivers the details they need to accept it safely."/><div className="two-col"><form className="panel form-card" onSubmit={submitDonation}><div className="form-grid"><label className="span-two">Food name<input required minLength="2" value={donationForm.food_name} onChange={set('food_name')} placeholder="e.g. Rice, sambar and vegetable palya"/></label><label>Available quantity<input required type="number" min="0.1" step="0.1" value={donationForm.quantity} onChange={set('quantity')} placeholder="45"/></label><label>Unit<select value={donationForm.quantity_unit} onChange={set('quantity_unit')}><option value="meals">Meals</option><option value="kg">Kilograms</option><option value="servings">Servings</option><option value="packets">Packets</option></select></label><label>Food type<select value={donationForm.food_type} onChange={set('food_type')}><option value="vegetarian">Vegetarian</option><option value="non_vegetarian">Non-vegetarian</option><option value="fresh_produce">Fresh produce</option><option value="packaged">Packaged food</option><option value="bakery">Bakery</option><option value="other">Other</option></select></label><label>Safe collection by<input required type="datetime-local" min={new Date().toISOString().slice(0,16)} value={donationForm.safe_until} onChange={set('safe_until')}/></label><label className="span-two">Food photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={photo}/><small>JPEG, PNG or WebP, maximum 4 MB.</small></label><label className="span-two">Handling and allergen notes<textarea rows="4" value={donationForm.description} onChange={set('description')} placeholder="Preparation time, allergens, packaging, pickup instructions…"/></label></div><div className="small-disclaimer"><ShieldCheck size={15}/> Only list food prepared and stored safely. Include allergens and a realistic collection deadline.</div><button className="button primary full-button" disabled={busy || ownOrg?.verification_status !== 'approved'}>{busy ? 'Publishing…' : 'Publish listing'} <ArrowRight size={16}/></button></form><aside className="panel aside-note"><span className="large-icon"><Package size={21}/></span><h3>Food is matched to real need</h3><p>Donors can see how much each verified receiver still needs. A request for 100 meals won't accept 45; a request for 30 can use 30 and leave 15 available for another organisation.</p><div className="match-equation"><span>Donation</span><b>45 meals</b><i>→</i><span>Request need</span><b>30 meals</b><span>Available after match</span><b>15 meals</b></div><p className="fineprint">Matching compares quantities in the same unit. Safe-by time and receiver verification are checked before reservation.</p></aside></div></>;
}
function DonorRequests({ matching,workspace,query,setQuery,matchDonation,busy,ownOrg }) {
  const available = workspace.donations.filter((d) => d.donor_org_id === ownOrg?.id && d.status === 'available');
  const receiverOrgs = workspace.organizations.filter((o) => ['ngo','ashram','orphanage','old_age_home','community_kitchen','shelter'].includes(o.kind));
  return <><SectionHeader eyebrow="MATCH BY NEED" title="Receiver requests" description="Requests show what remains after confirmed deliveries and active reservations."/><div className="toolbar"><label className="search-input"><Search size={16}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search receiver or city"/></label><span>{matching.length} open needs</span></div><div className="request-cards">{matching.map((r) => {const org = r.organization || workspace.organizations.find((o) => o.id === r.receiver_org_id);const remaining = remainingNeed(r,workspace.allocations);return <article className="request-card" key={r.id}><div className="request-card-head"><span className="large-icon"><HeartHandshake size={20}/></span><span className={`badge ${isDemo ? 'pending' : 'good'}`}>{isDemo ? 'Sample only' : 'Verified'}</span></div><h3>{org?.name || 'Receiver organisation'}</h3><p>{kindLabels[org?.kind] || 'Community organisation'}</p><div className="org-location"><MapPin size={14}/>{org?.city}, {org?.address}</div><div className="request-metrics"><div><small>Still needed</small><b>{remaining} {r.quantity_unit}</b></div><div><small>Required by</small><b>{prettyDate(r.needed_by)}</b></div><div><small>Preference</small><b>{r.food_preferences}</b></div></div><div className="allocate-row"><select defaultValue="" id={`donation-${r.id}`} disabled={!available.length || ownOrg?.verification_status !== 'approved'}><option value="" disabled>Choose your available listing</option>{available.filter((d) => d.quantity_unit === r.quantity_unit && Number(d.quantity) >= remaining && (r.food_preferences === 'any' || d.food_type === r.food_preferences) && new Date(d.safe_until) > new Date()).map((d) => <option value={d.id} key={d.id}>{d.food_name} · {d.quantity} {d.quantity_unit}</option>)}</select><button className="button primary" disabled={busy || ownOrg?.verification_status !== 'approved'} onClick={() => {const id=document.getElementById(`donation-${r.id}`)?.value;if(id)matchDonation(id,r.id)}}>Match <ArrowRight size={15}/></button></div><small className="match-caption">A listing must cover the full remaining need in the same unit.</small></article>})}{!matching.length && <Empty icon={Search} title="No matching requests" text="No open, verified receiver requests match your search."/>}</div><section className="panel directory-panel"><SectionHeader eyebrow="VERIFIED RECEIVER DIRECTORY" title="Karnataka organisations" description="See registered receivers and their outstanding need. A receiver with no open need is not offered a match."/><div className="directory-grid">{receiverOrgs.map((org)=>{const needs=workspace.requests.filter((r)=>r.receiver_org_id===org.id);const remaining=needs.filter((r)=>remainingNeed(r,workspace.allocations)>0).map((r)=>`${remainingNeed(r,workspace.allocations)} ${r.quantity_unit} still needed`).join(' · ');const received=needs.filter((r)=>Number(r.received_quantity)>0).map((r)=>`${r.received_quantity} ${r.quantity_unit} received`).join(' · ');return <article className="directory-card" key={org.id}><div className="org-card-top"><div className="org-initial">{org.name.slice(0,1)}</div><span className={`badge ${isDemo ? 'pending' : org.verification_status==='approved'?'good':'pending'}`}>{isDemo ? 'Sample only' : statusLabels[org.verification_status]}</span></div><b>{org.name}</b><span>{kindLabels[org.kind]} · {org.city}</span><small>{remaining || `No open food need${received ? ` · ${received}` : ''}`}</small></article>})}{!receiverOrgs.length&&<Empty icon={Building2} title="No receiver organisations yet" text="Verified partners appear after onboarding review."/>}</div></section></>;
}
function DonationCards({ donations,role,ownOrg,photoUrls,matchDonation,busy,workspace }) {
  return <div className="donation-grid">{donations.map((d) => {const org = d.organization || workspace?.organizations.find((o) => o.id === d.donor_org_id);const displayStatus = d.status === 'available' && new Date(d.safe_until) <= new Date() ? 'expired' : d.status;const reqs = workspace?.requests.filter((r) => r.receiver_org_id === ownOrg?.id && ['open','reserved'].includes(r.status) && r.quantity_unit === d.quantity_unit && Number(d.quantity) >= remainingNeed(r,workspace.allocations)) || [];return <article className="food-card" key={d.id}>{photoUrls?.[d.id] ? <img className="food-image" src={photoUrls[d.id]} alt={d.food_name}/> : <div className="food-image placeholder"><Utensils size={23}/></div>}<div className="food-info"><div className="food-top"><span className={`badge ${displayStatus === 'available' ? 'good' : displayStatus === 'expired' ? 'bad' : 'pending'}`}>{statusLabels[displayStatus] || displayStatus}</span><small>{prettyDate(d.safe_until)}</small></div><h3>{d.food_name}</h3><p>{d.description || 'Food donation available for coordination.'}</p><div className="food-bottom"><span><Package size={14}/>{d.quantity} {d.quantity_unit}</span><span><MapPin size={14}/>{org?.city || 'Karnataka'}</span></div><div className="donor-name">Donor · {org?.name || 'Partner organisation'}</div>{role === 'receiver' && <div className="small-disclaimer"><HeartHandshake size={14}/> Donors match available food against your open request.</div>}</div></article>})}{!donations.length && <Empty icon={Package} title="No food listings available" text="New donations from verified partners appear here."/>}</div>;
}
function DonationView({ workspace,currentRole,ownOrg,photoUrls,matchDonation,busy,setTab }) {
  const rows = currentRole === 'admin' ? workspace.donations : currentRole === 'donor' ? workspace.donations.filter((d) => d.donor_org_id === ownOrg?.id) : workspace.donations.filter((d) => (d.status === 'available' && new Date(d.safe_until) > new Date()) || d.receiver_org_id === ownOrg?.id);
  return <><SectionHeader eyebrow="FOOD NETWORK" title={currentRole === 'receiver' ? 'Available food' : 'Food donations'} description="Each listing has a safe-by time and a traceable handoff status." action={currentRole === 'donor' ? <button className="button primary" onClick={() => setTab('new')}><Plus size={16}/> New listing</button> : null}/><DonationCards donations={rows} role={currentRole} ownOrg={ownOrg} photoUrls={photoUrls} matchDonation={matchDonation} busy={busy} workspace={workspace}/></>;
}
function RequestView({ workspace,ownOrg,currentRole,setTab }) {
  const rows = currentRole === 'admin' ? workspace.requests : workspace.requests.filter((r) => r.receiver_org_id === ownOrg?.id);
  const [form,setForm] = useState(requestDefaults);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  async function submit(e) { e.preventDefault();setSaving(true);setError('');try { if(isDemo) throw new Error('Demo mode is read-only. Sign up as a receiver to submit a request.');await createRequest(ownOrg.id,form);window.location.reload();}catch(err){setError(err.message)}finally{setSaving(false)} }
  return <><SectionHeader eyebrow="RECEIVER WORKSPACE" title={currentRole === 'admin' ? 'Food requests' : 'My food requests'} description="Post clear quantities and a required-by time so donors can match responsibly."/>
    {currentRole === 'receiver' && <form className="inline-request panel" onSubmit={submit}><div className="inline-request-title"><h3>Post a food need</h3><p>Pending requests stay private to your organisation until an admin verifies you.</p></div><div className="form-grid"><label>Quantity needed<input type="number" min="0.1" step="0.1" required value={form.quantity} onChange={(e)=>setForm({...form,quantity:e.target.value})}/></label><label>Unit<select value={form.quantity_unit} onChange={(e)=>setForm({...form,quantity_unit:e.target.value})}><option value="meals">Meals</option><option value="kg">Kilograms</option><option value="servings">Servings</option><option value="packets">Packets</option></select></label><label>Required by<input type="datetime-local" required min={new Date().toISOString().slice(0,16)} value={form.needed_by} onChange={(e)=>setForm({...form,needed_by:e.target.value})}/></label><label>Food preference<select value={form.food_preferences} onChange={(e)=>setForm({...form,food_preferences:e.target.value})}><option value="any">Any</option><option value="vegetarian">Vegetarian</option><option value="non_vegetarian">Non-vegetarian</option><option value="fresh_produce">Fresh produce</option><option value="packaged">Packaged</option></select></label><label className="span-two">Notes<textarea rows="2" value={form.notes} onChange={(e)=>setForm({...form,notes:e.target.value})} placeholder="Beneficiary count, pickup capacity, dietary needs…"/></label></div>{error && <div className="inline-error">{error}</div>}<button className="button primary" disabled={saving || !ownOrg}>{saving?'Publishing…':'Publish request'} <ArrowRight size={15}/></button></form>}
    <div className="data-list">{rows.map((r) => <article className="data-row" key={r.id}><span className="data-icon"><Utensils size={17}/></span><div className="data-main"><b>{r.organization?.name || workspace.organizations.find((o)=>o.id===r.receiver_org_id)?.name}</b><span>{r.organization?.city || ''} · {r.food_preferences} · needed {prettyDate(r.needed_by)}</span><div className="need-progress"><i style={{width:`${Math.max(4,100-(remainingNeed(r,workspace.allocations)/Number(r.quantity||1))*100)}%`}}/></div><small>{remainingNeed(r,workspace.allocations)} {r.quantity_unit} remaining · {Number(r.received_quantity||0)} received</small></div><b className="quantity-label">{r.quantity} {r.quantity_unit}</b><span className={`badge ${r.status==='fulfilled'?'good':'pending'}`}>{statusLabels[r.status]||r.status}</span></article>)}{!rows.length && <Empty icon={Utensils} title="No food requests yet" text="Requests submitted by your organization will appear here."/>}</div>
  </>;
}
function TrackingView({ workspace,currentRole,selectedAllocation,setSelectedTracking,updateDelivery,busy }) {
  const visible = currentRole === 'admin' ? workspace.allocations : workspace.allocations.filter((a) => currentRole === 'donor' ? a.donation?.donor_org_id === workspace.profile?.organization_id : a.request?.receiver_org_id === workspace.profile?.organization_id);
  const allocation = visible.find((a) => a.id === selectedAllocation?.id) || visible[0];
  const next = allocation?.status === 'assigned' && ['donor','admin'].includes(currentRole) ? 'collected' : allocation?.status === 'collected' && ['donor','admin'].includes(currentRole) ? 'in_transit' : allocation?.status === 'in_transit' && currentRole === 'receiver' ? 'delivered' : null;
  const eventNames = ['assigned','collected','in_transit','delivered'];
  return <><SectionHeader eyebrow="DELIVERY TRANSPARENCY" title="Track food handoffs" description="Time-stamped updates from matching to receiver confirmation. Location is optional and only shared after browser permission."/>
    {!visible.length ? <Empty icon={Truck} title="No deliveries to track" text="A matched donation will appear here with its handoff timeline."/> : <div className="tracking-layout"><section className="panel tracking-detail"><div className="tracking-select"><label>Choose a delivery<select value={allocation?.id || ''} onChange={(e)=>setSelectedTracking(e.target.value)}>{visible.map((a)=><option value={a.id} key={a.id}>{a.donation?.food_name} · {a.request?.organization?.name || 'Receiver'}</option>)}</select></label><span className={`badge ${allocation?.status==='delivered'?'good':'pending'}`}>{statusLabels[allocation?.status]||allocation?.status}</span></div><div className="route-pair"><div><span className="route-dot pickup"/><small>PICKUP</small><b>{allocation?.donation?.organization?.name}</b><span>{allocation?.donation?.organization?.address || allocation?.donation?.organization?.city}</span></div><i/><div><span className="route-dot receiver"/><small>RECEIVER</small><b>{allocation?.request?.organization?.name}</b><span>{allocation?.request?.organization?.address || allocation?.request?.organization?.city}</span></div></div><div className="timeline">{eventNames.map((s) => {const done=eventNames.indexOf(allocation?.status)>=eventNames.indexOf(s);const event=allocation?.events?.find((e)=>e.status===s);return <div className={`timeline-item ${done?'done':''}`} key={s}><span className="timeline-dot">{done&&<Check size={11}/>}</span><span><b>{statusLabels[s]}</b><small>{event ? prettyDate(event.recorded_at) : done ? 'Recorded' : 'Awaiting update'}</small></span></div>})}</div><div className="location-consent"><MapPin size={15}/><span>When you record a delivery update, your browser may ask to share location. You can deny it; status tracking still works.</span></div>{next && !isDemo && <button className="button primary full-button" disabled={busy} onClick={() => updateDelivery(allocation.id,next)}>{busy?'Saving update…':next==='delivered'?'Confirm food received':`Record ${statusLabels[next].toLowerCase()}`} <ArrowRight size={15}/></button>}{isDemo && <div className="small-disclaimer">Demo status and coordinates are synthetic and cannot be changed.</div>}</section><section className="panel map-panel"><div className="map-title"><div><span className="section-kicker">MAP OVERVIEW</span><h3>Pickup to receiver</h3></div><span className="map-legend"><i/> route &nbsp; <i/> last GPS</span></div><TrackingMap allocation={allocation}/><div className="map-attribution">Map tiles © OpenStreetMap contributors</div></section></div>}
    <section className="panel event-log"><SectionHeader eyebrow="AUDIT TRAIL" title="Delivery updates" description="Events are stored with server timestamps and visible to the donor, receiver and admin."/>{allocation?.events?.length ? [...allocation.events].reverse().map((e) => <div className="event-row" key={e.id || `${e.status}-${e.recorded_at}`}><span className="event-indicator"><Check size={13}/></span><span><b>{statusLabels[e.status] || e.status}</b><small>{e.note || 'Status confirmed'}</small></span><time>{prettyDate(e.recorded_at)}</time><span className="event-location">{e.latitude != null ? `${Number(e.latitude).toFixed(4)}, ${Number(e.longitude).toFixed(4)}` : 'No GPS shared'}</span></div>) : <Empty icon={Activity} title="No delivery updates" text="Progress events appear as the handoff moves forward."/>}</section>
  </>;
}
function Empty({ icon: Icon, title, text }) { return <div className="empty"><span><Icon size={21}/></span><b>{title}</b><p>{text}</p></div>; }

createRoot(document.getElementById('root')).render(<App/>);
