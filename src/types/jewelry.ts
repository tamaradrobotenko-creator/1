export type ProductCategory =
  | 'EARRINGS'
  | 'RINGS'
  | 'BRACELETS'
  | 'CHAINS'
  | 'PENDANTS';

export type MetalType =
  | 'YELLOW_GOLD_585'
  | 'ROSE_GOLD_585'
  | 'WHITE_GOLD_750'
  | 'SILVER_925'
  | 'PLATINUM_950';

export type GemstoneType =
  | 'DIAMOND'
  | 'EMERALD'
  | 'SAPPHIRE'
  | 'RUBY'
  | 'PEARL'
  | 'CITRINE'
  | 'NONE';

export type AppLanguage = 'RU' | 'UA' | 'EN';

export type TryOnEngineMode = 'OFFLINE_AR' | 'AI_PHOTOREAL';

export type DeliveryMethod = 'CARRIER' | 'SELF_PICKUP';

export type CarrierType = 'NOVA_POSHTA' | 'UKRPOSHTA' | 'MEEST';

export type PickupLocation = 'KYIV_CENTER' | 'ODESA_CENTER' | 'LVIV_CENTER';

export type OrderStatus =
  | 'NEW'
  | 'CONFIRMED'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELLED';

export type PaymentMethod = 'FULL_PREPAY' | 'COD_PREPAY' | 'PICKUP_PAY';

export type PaymentStatus = 'UNPAID' | 'PREPAID_PARTIAL' | 'PAID';

export type ContactMessenger = 'TELEGRAM' | 'VIBER';

export type NavTabId = 'AR_STUDIO' | 'CATALOG' | 'FAVORITES' | 'BAG' | 'ORDERS';

export type WarpMode = 'none' | 'neck_curve' | 'wrist_wrap' | 'finger_wrap';

export type OcclusionMode = 'none' | 'neck_edges' | 'ear_lobe' | 'finger_3d';

export type PhysicsMode = 'PENDULUM' | 'RIGID';

export interface ArContractV2 {
  sizeMm: {
    width: number;
    height: number;
  };
  source: {
    captureType: string;
    needsWarp: boolean;
    warpMode: WarpMode;
  };
  layers: {
    primary: string;
    secondary: string;
    back: string;
    specularMask: string;
  };
  anchors: {
    attachPoint: { x: number; y: number };
    pivotPoint: { x: number; y: number };
  };
  occlusion: {
    mode: OcclusionMode;
    edgeFade: number;
    applyToSecondary: boolean;
  };
  physics: {
    enabled: boolean;
    mode: PhysicsMode;
    stiffness: number;
    damping: number;
    gravityScale: number;
    maxSwingDeg: number;
  };
  optics: {
    brightness: number;
    contrast: number;
    saturation: number;
    specularIntensity: number;
    shadowOpacity: number;
  };
  categoryConfig: {
    chainLengthCm: number;
    defaultFinger: string;
    splitMode: string;
    cutYFraction: number;
    earringStyle: string;
  };
  fitOffset: {
    x: number;
    y: number;
    scale: number;
    rotationDeg: number;
  };
  status: string;
}

export interface ProductVariant {
  variant_id: string;
  variant_size: string;
  variant_sku?: string | null;
  retail_price: number;
  available_qty: number;
  length_mode?: 'fixed' | 'adjustable' | null;
  base_length_cm?: number | null;
  extender_cm?: number | null;
}

export interface CatalogProduct {
  id: string;
  name: string;
  nameRu?: string;
  nameUa?: string;
  collection: string;
  category: ProductCategory;
  rawCategory?: string;
  subgroupSlug?: string;
  subgroupNameUa?: string;
  subgroupNameRu?: string;
  claspType?: string;
  priceUah: number;
  oldPriceUah?: number;
  defaultMetal: MetalType;
  availableMetals: string[];
  gemstone: GemstoneType;
  stoneColors?: string[];
  weightGrams: number;
  sizes: string[];
  lengthCm: number;
  widthMm: number;
  heightMm: number;
  description: string;
  descriptionRu?: string;
  descriptionUa?: string;
  silhouette: string;
  newArrival: boolean;
  bestseller: boolean;
  published: boolean;
  inStock: boolean;
  stockCount: number;
  photoUrl: string;
  galleryImages?: string[];
  rating: number;
  reviewsCount: number;
  groupIds: string[];
  contractVersion: number;
  arContract: ArContractV2;
  updatedAt?: number;
  ourSku?: string;
  coating?: string;
  coatingRu?: string;
  coatingUa?: string;
  material?: string;
  materialRu?: string;
  materialUa?: string;
  insertStone?: string;
  insertStoneRu?: string;
  insertStoneUa?: string;
  tryonSpriteUrl?: string | null;
  anchorX?: number;
  anchorY?: number;
  defaultScale?: number;
  baseAngleDeg?: number;
  variants?: ProductVariant[];
  source?: 'supabase' | 'firestore' | 'test';
  publicationStatus?: 'draft' | 'published';
  constructionTypeId?: string;
  constructionTypeUa?: string;
  constructionTypeRu?: string;
  fasteningTypeId?: string;
  fasteningTypeUa?: string;
  fasteningTypeRu?: string;
  pairConfig?: string;
  earringCalibration?: Record<string, unknown>;
  ringSizeMode?: string;
  ringSizingStandard?: 'standard_diameter' | 'supplier_table';
  ringMinDiameterMm?: number;
  ringMaxDiameterMm?: number;
  lengthAdjustMode?: string;
  minLengthCm?: number;
  maxLengthCm?: number;
  fasteningPositionsCm?: number[];
  tryonSpriteLeftUrl?: string | null;
  tryonSpriteRightUrl?: string | null;
  legacyArExempt?: boolean;
}

export interface StorefrontGroup {
  id: string;
  title: string;
  builtInCategory: ProductCategory | null;
  visible: boolean;
  isBuiltIn: boolean;
  sortOrder: number;
}

export interface CustomButton {
  id: string;
  label: string;
  placement: string;
  actionType: string;
  targetValue: string;
  visible: boolean;
}

export interface StorefrontConfig {
  groups: StorefrontGroup[];
  hiddenButtonKeys: string[];
  customButtons: CustomButton[];
  updatedAt?: number;
}

export interface UserProfileDoc {
  userId: string;
  email: string;
  displayName: string;
  language: AppLanguage;
  tryOnEngineMode: TryOnEngineMode;
  favoriteIds: string[];
  deliveryMethod: DeliveryMethod;
  carrier: CarrierType;
  pickupLocation: PickupLocation;
  fullName: string;
  phone: string;
  preferredMessenger?: ContactMessenger;
  messengerContact?: string;
  city: string;
  branchOrAddress: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface CartDocItem {
  id: string;
  userId: string;
  productId: string;
  selectedMetal: MetalType;
  selectedSize: string;
  quantity: number;
  createdAt?: number;
  updatedAt?: number;
}

export interface OrderDoc {
  id: string;
  userId: string;
  customerEmail: string;
  orderNumber: string;
  status: OrderStatus;
  totalUah: number;
  itemsCount: number;
  items: string[];
  deliveryMethod: DeliveryMethod;
  carrier: CarrierType;
  pickupLocation: PickupLocation;
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  preferredMessenger?: ContactMessenger;
  messengerContact?: string;
  guestAccessCode?: string;
  isNonPickup?: boolean;
  termsAccepted?: boolean;
  fullName: string;
  phone: string;
  city: string;
  branchOrAddress: string;
  comment: string;
  createdAt: number;
  updatedAt: number;
}

export type UserRole = 'customer' | 'manager' | 'admin';

export interface AuthState {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  emailVerified: boolean;
  role: UserRole;
  isAdmin: boolean;
  isManager: boolean;
}
