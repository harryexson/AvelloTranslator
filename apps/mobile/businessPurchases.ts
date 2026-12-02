// Desktop accounts use the dedicated business website. Do not bundle the
// native store SDK (or its browser purchase mocks) into the Expo web preview.
import type { PurchasesPackage } from 'react-native-purchases';
export type { PurchasesPackage } from 'react-native-purchases';
const unavailable = async (..._args: unknown[]): Promise<never> => { throw Error('Open the Speakira Business website on a computer. Store purchases are available in the iOS and Android builds.'); };
const Purchases = {
  isConfigured: async (): Promise<boolean> => false,
  configure: (..._args: unknown[]): void => { throw Error('Store purchases require a native build.'); },
  logIn: unavailable,
  logOut: unavailable,
  getOfferings: unavailable as () => Promise<{ all: Record<string, { availablePackages: PurchasesPackage[] }> }>,
  purchasePackage: unavailable,
  restorePurchases: unavailable,
};
export default Purchases;
