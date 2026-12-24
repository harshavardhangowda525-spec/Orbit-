'use client';

import { useEffect, useState } from 'react';

/** Phone or laptop layout (a laptop has the side menu and two columns). */
export function usePhone() {
  const [phone, setPhone] = useState(true);
  useEffect(() => {
    const m = window.matchMedia('(max-width: 1023px)');
    const f = () => setPhone(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return phone;
}
