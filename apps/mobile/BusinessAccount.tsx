import React from 'react';
import SubscriptionAccount from './SubscriptionAccount';
/** Compatibility entry: business access is consumption-only in the native app. */
export default function BusinessAccount({onBack}:{onBack:()=>void}) { return <SubscriptionAccount business onBack={onBack}/>; }
