import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

// Tracks the device accessibility preference so screen and sheet transitions respect reduced motion.
export function useReducedMotion() {
  const [reduced,setReduced]=useState(false);
  useEffect(() => {
    let active=true;
    AccessibilityInfo.isReduceMotionEnabled().then(value => {if(active)setReduced(value);}).catch(() => {});
    const subscription=AccessibilityInfo.addEventListener('reduceMotionChanged',setReduced);
    return () => {active=false;subscription.remove();};
  },[]);
  return reduced;
}
