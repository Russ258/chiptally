import { useState,useCallback,useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';

// Refreshes a screen's data on focus and ignores stale replies after navigation or identity changes.
export function useFocusData(load) {
  const [data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(null),[attempt,setAttempt]=useState(0),generation=useRef(0);
  useFocusEffect(useCallback(()=>{
    const current=++generation.current;setLoading(true);setError(null);
    load().then(value=>{if (generation.current===current) setData(value);}).catch(cause=>{if (generation.current===current) setError(cause);}).finally(()=>{if (generation.current===current) setLoading(false);});
    return ()=>{generation.current++;};
  },[load,attempt]));
  return {data,loading,error,retry:()=>setAttempt(value=>value+1)};
}
