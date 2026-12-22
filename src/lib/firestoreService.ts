import { buildStaffAuthHeaders } from './adminSession';
import {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
type Unsubscribe = () => void;
import {
  ArContractV2,
  AppLanguage,
  CarrierType,
  CartDocItem,
  CatalogProduct,
  CustomButton,
  DeliveryMethod,
  GemstoneType,
  MetalType,
  OrderDoc,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  PickupLocation,
  ProductCategory,
  StorefrontConfig,
  StorefrontGroup,
  UserProfileDoc,
} from '../types/jewelry';
import { auth, googleProvider } from './firebase';

export const ADMIN_EMAIL = 'tamaradrobotenko@gmail.com';

export const DEFAULT_STOREFRONT_GROUPS: StorefrontGroup[] = [
  {
    id: 'group_earrings',
    title: 'Серьги',
    builtInCategory: 'EARRINGS',
    visible: true,
    isBuiltIn: true,
    sortOrder: 0,
  },
  {
    id: 'group_rings',
    title: 'Кольца',
    builtInCategory: 'RINGS',
    visible: true,
    isBuiltIn: true,
    sortOrder: 1,
  },
  {
    id: 'group_bracelets',
    title: 'Браслеты',
    builtInCategory: 'BRACELETS',
    visible: true,
    isBuiltIn: true,
    sortOrder: 2,
  },
  {
    id: 'group_chains',
    title: 'Цепочки',
    builtInCategory: 'CHAINS',
    visible: true,
    isBuiltIn: true,
    sortOrder: 3,
  },
  {
    id: 'group_pendants',
    title: 'Кулоны',
    builtInCategory: 'PENDANTS',
    visible: true,
    isBuiltIn: true,
    sortOrder: 4,
  },
  {
    id: 'group_brooch',
    title: 'Брошки',
    builtInCategory: null,
    visible: true,
    isBuiltIn: false,
    sortOrder: 5,
  },
];

export const DEFAULT_STOREFRONT_CONFIG: StorefrontConfig = {
  groups: DEFAULT_STOREFRONT_GROUPS,
  hiddenButtonKeys: [],
  customButtons: [],
};

function toMillis(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;

  if (
    val &&
    typeof val === 'object' &&
    'seconds' in val &&
    typeof (val as { seconds: unknown }).seconds === 'number'
  ) {
    return (val as { seconds: number }).seconds * 1000;
  }
  return Date.now();
}

export function createDefaultArContract(
  category: ProductCategory,
  overrides?: Partial<ArContractV2>
): ArContractV2 {
  const isNeck = category === 'CHAINS' || category === 'PENDANTS';
  const isWrist = category === 'BRACELETS';
  const isRing = category === 'RINGS';
  const isEar = category === 'EARRINGS';

  const base: ArContractV2 = {
    sizeMm: {
      width: isEar ? 18 : isRing ? 20 : isWrist ? 62 : 42,
      height: isEar ? 32 : isRing ? 22 : isWrist ? 24 : 48,
    },
    source: {
      captureType: 'studio_cutout',
      needsWarp: false,
      warpMode: isNeck
        ? 'neck_curve'
        : isWrist
          ? 'wrist_wrap'
          : isRing
            ? 'finger_wrap'
            : 'none',
    },
    layers: {
      primary: '',
      secondary: '',
      back: '',
      specularMask: '',
    },
    anchors: {
      attachPoint: { x: 0.5, y: isEar ? 0.12 : 0.5 },
      pivotPoint: { x: 0.5, y: isEar ? 0.12 : 0.5 },
    },
    occlusion: {
      mode: isNeck
        ? 'neck_edges'
        : isEar
          ? 'ear_lobe'
          : isRing
            ? 'finger_3d'
            : 'none',
      edgeFade: isNeck ? 0.18 : 0.1,
      applyToSecondary: false,
    },
    physics: {
      enabled: isEar || category === 'PENDANTS',
      mode: isEar || category === 'PENDANTS' ? 'PENDULUM' : 'RIGID',
      stiffness: 18,
      damping: 4.5,
      gravityScale: 1,
      maxSwingDeg: 18,
    },
    optics: {
      brightness: 1,
      contrast: 1.04,
      saturation: 1.02,
      specularIntensity: 0.35,
      shadowOpacity: 0.35,
    },
    categoryConfig: {
      chainLengthCm: category === 'CHAINS' ? 45 : 0,
      defaultFinger: isRing ? 'ring' : '',
      splitMode: 'none',
      cutYFraction: 0.5,
      earringStyle: isEar ? 'drop' : '',
    },
    fitOffset: {
      x: 0,
      y: 0,
      scale: 1,
      rotationDeg: 0,
    },
    status: 'READY',
  };

  if (!overrides) return base;

  const merged: ArContractV2 = {
    sizeMm: { ...base.sizeMm, ...(overrides.sizeMm ?? {}) },
    source: { ...base.source, ...(overrides.source ?? {}) },
    layers: { ...base.layers, ...(overrides.layers ?? {}) },
    anchors: {
      attachPoint: {
        ...base.anchors.attachPoint,
        ...(overrides.anchors?.attachPoint ?? {}),
      },
      pivotPoint: {
        ...base.anchors.pivotPoint,
        ...(overrides.anchors?.pivotPoint ?? {}),
      },
    },
    occlusion: { ...base.occlusion, ...(overrides.occlusion ?? {}) },
    physics: { ...base.physics, ...(overrides.physics ?? {}) },
    optics: { ...base.optics, ...(overrides.optics ?? {}) },
    categoryConfig: {
      ...base.categoryConfig,
      ...(overrides.categoryConfig ?? {}),
    },
    fitOffset: { ...base.fitOffset, ...(overrides.fitOffset ?? {}) },
    status: overrides.status ?? base.status,
  };

  // Enforce: applyToSecondary is ALWAYS false for neck_edges
  if (merged.occlusion.mode === 'neck_edges') {
    merged.occlusion.applyToSecondary = false;
  }

  return merged;
}

function normalizeCategory(raw: unknown): ProductCategory {
  const s = String(raw ?? 'RINGS').toUpperCase();
  if (
    s === 'EARRINGS' ||
    s === 'RINGS' ||
    s === 'BRACELETS' ||
    s === 'CHAINS' ||
    s === 'PENDANTS'
  ) {
    return s;
  }
  if (s.includes('EAR')) return 'EARRINGS';
  if (s.includes('BRAC')) return 'BRACELETS';
  if (s.includes('CHAIN') || s.includes('NECK')) return 'CHAINS';
  if (s.includes('PEND')) return 'PENDANTS';
  return 'RINGS';
}

// ---------- Authentication (Popup + Redirect Fallback for Mobile / Telegram) ----------

function shouldUseRedirectDirectly(): boolean {
  if (typeof window === 'undefined') return false;
  const tg = (window as unknown as { Telegram?: { WebApp?: unknown } }).Telegram
    ?.WebApp;
  return Boolean(tg);
}

export async function completeRedirectSignInIfPending(): Promise<User | null> {
  try {
    const result = await getRedirectResult(auth);
    return result?.user ?? null;
  } catch {
    return null;
  }
}

export async function signInWithGoogleSmart(): Promise<{
  user: User | null;
  redirected?: boolean;
  errorCode?: string;
  errorMessage?: string;
}> {
  if (shouldUseRedirectDirectly()) {
    try {
      await signInWithRedirect(auth, googleProvider);
      return { user: null, redirected: true };
    } catch (err) {
      const code =
        typeof err === 'object' && err && 'code' in err
          ? String((err as { code: unknown }).code)
          : 'auth/unknown';
      return {
        user: null,
        errorCode: code,
        errorMessage:
          err instanceof Error ? err.message : 'Ошибка входа через Google',
      };
    }
  }

  try {
    const cred = await signInWithPopup(auth, googleProvider);
    return { user: cred.user };
  } catch (err) {
    const code =
      typeof err === 'object' && err && 'code' in err
        ? String((err as { code: unknown }).code)
        : 'auth/unknown';

    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      try {
        await signInWithRedirect(auth, googleProvider);
        return { user: null, redirected: true };
      } catch (redirectErr) {
        const redirectCode =
          typeof redirectErr === 'object' && redirectErr && 'code' in redirectErr
            ? String((redirectErr as { code: unknown }).code)
            : 'auth/unknown';
        return {
          user: null,
          errorCode: redirectCode,
          errorMessage:
            redirectErr instanceof Error
              ? redirectErr.message
              : 'Ошибка входа через Google',
        };
      }
    }

    return {
      user: null,
      errorCode: code,
      errorMessage:
        err instanceof Error ? err.message : 'Ошибка входа через Google',
    };
  }
}

export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

export async function checkIsAdmin(user: User): Promise<boolean> {
  if (
    user.email?.toLowerCase() === ADMIN_EMAIL &&
    user.emailVerified !== false
  ) {
    return true;
  }
  // Other staff roles are resolved by /api/auth/role in resolveUserRole.
  return false;
}

// ---------- storefrontConfig/main (Readable Without Auth) ----------

const shopEvents = new EventTarget();
export function subscribeStorefrontConfig(onData: (config: StorefrontConfig) => void): Unsubscribe {
  let active = true;
  let sequence = 0;
  async function refresh() {
    const seq = ++sequence;
    try {
      const res = await fetch('/api/shop/storefront', {cache:'no-store'});
      if (!res.ok) throw Error();
      const data = (await res.json()).config;
      if (!active || seq!==sequence) return;
      if (!data) return onData(DEFAULT_STOREFRONT_CONFIG);

      const groups: StorefrontGroup[] = Array.isArray(data.groups)
        ? (data.groups as Array<Record<string, unknown>>)
            .map((g, idx) => ({
              id: String(g.id ?? `group_${idx}`),
              title: String(g.title ?? 'Группа'),
              builtInCategory: g.builtInCategory
                ? normalizeCategory(g.builtInCategory)
                : null,
              visible: g.visible !== false,
              isBuiltIn: Boolean(g.isBuiltIn),
              sortOrder: Number(g.sortOrder ?? idx),
            }))
            .sort((a, b) => a.sortOrder - b.sortOrder)
        : DEFAULT_STOREFRONT_GROUPS;

      const hiddenButtonKeys = Array.isArray(data.hiddenButtonKeys)
        ? data.hiddenButtonKeys.map(String)
        : [];

      const customButtons: CustomButton[] = Array.isArray(data.customButtons)
        ? (data.customButtons as Array<Record<string, unknown>>).map(
            (b, idx) => ({
              id: String(b.id ?? `btn_${idx}`),
              label: String(b.label ?? ''),
              placement: String(b.placement ?? 'HERO'),
              actionType: String(b.actionType ?? 'OPEN_GROUP'),
              targetValue: String(b.targetValue ?? ''),
              visible: b.visible !== false,
            })
          )
        : [];

      onData({
        groups,
        hiddenButtonKeys,
        customButtons,
        updatedAt: data.updatedAt ? toMillis(data.updatedAt) : undefined,
      });

    } catch { console.warn('Storefront settings unavailable'); }
  }
  void refresh();
  window.addEventListener('focus',refresh);
  shopEvents.addEventListener('shop',refresh);
  return () => {active=false; window.removeEventListener('focus',refresh);shopEvents.removeEventListener('shop',refresh);};
}
export async function saveStorefrontConfigStrict(
  config: StorefrontConfig
): Promise<{ ok: boolean; error?: string }> {
  try {
    const payload = {
      groups: config.groups.map((g, idx) => ({
        id: g.id,
        title: g.title,
        builtInCategory: g.builtInCategory ?? null,
        visible: Boolean(g.visible),
        isBuiltIn: Boolean(g.isBuiltIn),
        sortOrder: idx,
      })),
      hiddenButtonKeys: config.hiddenButtonKeys,
      customButtons: config.customButtons.map((b) => ({
        id: b.id,
        label: b.label,
        placement: b.placement,
        actionType: b.actionType,
        targetValue: b.targetValue,
        visible: Boolean(b.visible),
      })),
    };
    const res=await fetch('/api/shop/storefront',{method:'PUT', headers:await buildStaffAuthHeaders(),body:JSON.stringify(payload)});
    if (!res.ok || !(await res.json()).config) throw Error('Storefront: '+res.status);
    shopEvents.dispatchEvent(new Event('shop'));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Ошибка сохранения storefrontConfig/main',
    };
  }
}

export function createDefaultUserProfile(user: User): UserProfileDoc {
  return {
    userId: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? '',
    language: 'UA',
    tryOnEngineMode: 'OFFLINE_AR',
    favoriteIds: [],
    deliveryMethod: 'CARRIER',
    carrier: 'NOVA_POSHTA',
    pickupLocation: 'KYIV_CENTER',
    fullName: user.displayName ?? '',
    phone: '',
    city: '',
    branchOrAddress: '',
  };
}

type CustomerState={revision:number;profile:UserProfileDoc;cart:CartDocItem[]};
async function requestState(uid:string, value?:CustomerState) {
  const user=auth.currentUser;
  if (!user || user.uid!==uid) throw Error('Session changed');
  const response=await fetch('/api/customer/state',{
    method:value?'PUT':'GET', cache:'no-store',
    headers:{Authorization:'Bearer '+await user.getIdToken(),'Content-Type':'application/json'},
    body:value?JSON.stringify(value):undefined
  });
  if (auth.currentUser?.uid!==uid) throw Error('Session changed');
  if (response.status===409) return undefined;
  if (!response.ok) throw Error('Customer state: '+response.status);
  const result=await response.json();
  if (value && result.revision!==value.revision+1) throw Error('Write failed');
  const state:CustomerState|null=value?{...value,revision:result.revision}:result.state;
  if (state!==null && state?.profile?.userId!==uid) throw Error('Invalid owner');
  return state;
}
export async function ensureAndLoadUserProfile(user:User):Promise<UserProfileDoc>{
  let state=await requestState(user.uid);
  if (state===null) {
    const profile=createDefaultUserProfile(user); const cart:CartDocItem[]=[];
    state=await requestState(user.uid,{revision:0,profile,cart}) ?? await requestState(user.uid);
  }
  if (!state) throw Error('Profile unavailable');
  return state.profile;
}
let pending=Promise.resolve();
function mutate(uid:string,change:(state:CustomerState)=>void) {
  const task=pending.then(async()=>{
    for(let i=0;i<4;i++){
      const state=await requestState(uid);
      if(!state) throw Error('Missing customer');
      change(state);
      if(await requestState(uid,state)){
        shopEvents.dispatchEvent(new Event('cart'));
        return;
      }
    }
    throw Error('Concurrent change');
  });
  pending=task.catch(()=>{});
  return task;
}
export function updateUserProfileStrict(profile:UserProfileDoc){
  return mutate(profile.userId,s=>{s.profile={...profile,updatedAt:Date.now()};});
}
export function subscribeUserCart(uid:string,onData:(items:CartDocItem[])=>void):Unsubscribe{
  let seq=0;
  async function refresh(){
    const id=++seq;
    try{
      const state=await requestState(uid);
      if(state && id===seq && auth.currentUser?.uid===uid) onData(state.cart);
    }catch{ console.warn('Cart refresh unavailable'); }
  }
  void refresh();
  window.addEventListener('focus',refresh);
  window.addEventListener('lovelook-cart-refresh',refresh);
  shopEvents.addEventListener('cart',refresh);
  return ()=>{seq++;window.removeEventListener('lovelook-cart-refresh',refresh);window.removeEventListener('focus',refresh);shopEvents.removeEventListener('cart',refresh);};
}
export function mergeGuestCartItems(uid:string,items:CartDocItem[]){
  return mutate(uid,s=>{
    for(const item of items){
      const found=s.cart.find(c=>c.productId===item.productId && c.selectedSize===item.selectedSize && c.selectedMetal===item.selectedMetal);
      if(found){found.quantity+=item.quantity;found.updatedAt=Date.now();}
      else s.cart.push({...item,id:crypto.randomUUID(),userId:uid,createdAt:Date.now()});
    }
  });
}
export function addOrIncrementCartItem(uid:string,product:CatalogProduct,selectedSize:string,_existing:CartDocItem[]){
  return mergeGuestCartItems(uid,[{id:'',userId:uid,productId:product.id,selectedMetal:product.defaultMetal,selectedSize,quantity:1}]);
}
export function updateCartItemQuantity(uid:string,item:CartDocItem,nextQty:number){
  if(nextQty<=0)return removeCartItem(uid,item.id);
  return mutate(uid,s=>{
    const row=s.cart.find(c=>c.id===item.id);
    if(row){row.quantity=nextQty;row.updatedAt=Date.now();}
  });
}
export function removeCartItem(uid:string,id:string){
  return mutate(uid,s=>{s.cart=s.cart.filter(c=>c.id!==id);});
}

// ---------- orders/{orderId} ----------

function normalizeOrderDoc(id: string, d: Record<string, unknown>): OrderDoc {
  const st = String(d.status ?? 'NEW').toUpperCase();
  const status: OrderStatus =
    st === 'CONFIRMED' ||
    st === 'SHIPPED' ||
    st === 'DELIVERED' ||
    st === 'CANCELLED'
      ? st
      : 'NEW';

  const rawPayMethod = String(d.paymentMethod ?? '');
  const paymentMethod: PaymentMethod | undefined =
    rawPayMethod === 'FULL_PREPAY' ||
    rawPayMethod === 'COD_PREPAY' ||
    rawPayMethod === 'PICKUP_PAY'
      ? rawPayMethod
      : undefined;

  const rawPayStatus = String(d.paymentStatus ?? '');
  const paymentStatus: PaymentStatus =
    rawPayStatus === 'PAID' || rawPayStatus === 'PREPAID_PARTIAL'
      ? rawPayStatus
      : 'UNPAID';

  return {
    id,
    userId: String(d.userId ?? ''),
    customerEmail: String(d.customerEmail ?? ''),
    orderNumber: String(d.orderNumber ?? id),
    status,
    totalUah: Math.max(0, Math.round(Number(d.totalUah ?? 0))),
    itemsCount: Math.max(0, Math.round(Number(d.itemsCount ?? 0))),
    items: Array.isArray(d.items) ? d.items.map(String) : [],
    deliveryMethod:
      d.deliveryMethod === 'SELF_PICKUP' ? 'SELF_PICKUP' : 'CARRIER',
    carrier:
      d.carrier === 'UKRPOSHTA' || d.carrier === 'MEEST'
        ? d.carrier
        : 'NOVA_POSHTA',
    pickupLocation:
      d.pickupLocation === 'ODESA_CENTER' || d.pickupLocation === 'LVIV_CENTER'
        ? d.pickupLocation
        : 'KYIV_CENTER',
    paymentMethod,
    paymentStatus,
    preferredMessenger:
      d.preferredMessenger === 'VIBER'
        ? 'VIBER'
        : d.preferredMessenger === 'TELEGRAM'
          ? 'TELEGRAM'
          : undefined,
    messengerContact:
      typeof d.messengerContact === 'string' ? d.messengerContact : undefined,
    guestAccessCode:
      typeof d.guestAccessCode === 'string' ? d.guestAccessCode : undefined,
    isNonPickup: Boolean(d.isNonPickup),
    termsAccepted: d.termsAccepted !== undefined ? Boolean(d.termsAccepted) : undefined,
    fullName: String(d.fullName ?? ''),
    phone: String(d.phone ?? ''),
    city: String(d.city ?? ''),
    branchOrAddress: String(d.branchOrAddress ?? ''),
    comment: String(d.comment ?? ''),
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export function subscribeOrders(
  uid: string, _isAdmin: boolean, onData: (orders: OrderDoc[]) => void
): Unsubscribe {
  let generation = 0;
  async function refresh() {
    const current = ++generation;
    if (auth.currentUser?.uid !== uid) return;
    try {
      const headers = await buildStaffAuthHeaders();
      if (auth.currentUser?.uid !== uid) return;
      const response = await fetch('/api/shop/history', {headers,cache:'no-store'});
      if (!response.ok) throw Error('History unavailable');
      const {orders} = await response.json() as {
        orders: Array<{id:string; snapshot:Record<string,unknown>}>;
      };
      if (generation !== current || auth.currentUser?.uid !== uid) return;
      onData(orders.map(row=>normalizeOrderDoc(row.id,row.snapshot))
        .sort((a,b)=>b.createdAt-a.createdAt));
    } catch {
      if (generation===current) onData([]);
      console.warn('Order history unavailable');
    }
  }
  void refresh();
  window.addEventListener('focus',refresh);
  window.addEventListener('lovelook-history',refresh);
  return () => {
    generation++;
    window.removeEventListener('focus',refresh);
    window.removeEventListener('lovelook-history',refresh);
  };
}

async function updateHistory(id:string, changes:Record<string,unknown>) {
  try {
    const response = await fetch('/api/shop/history',{
      method:'PATCH',headers:await buildStaffAuthHeaders(),
      body:JSON.stringify({...changes,id}),
    });
    if (!response.ok || !(await response.json()).ok) throw Error();
    window.dispatchEvent(new Event('lovelook-history'));
    return {ok:true};
  } catch {
    return {ok:false,error:'Не вдалося оновити замовлення / Не удалось обновить заказ'};
  }
}
export function updateOrderStatusStrict(id:string,status:OrderStatus) {
  return updateHistory(id,{status});
}
export function updateOrderAdminMetaStrict(id:string,patch:{paymentStatus?:PaymentStatus;isNonPickup?:boolean}) {
  return updateHistory(id,patch);
}

export async function updateUserLanguageStrict(
  profile: UserProfileDoc,
  language: AppLanguage
): Promise<void> {
  await updateUserProfileStrict({ ...profile, language });
}
