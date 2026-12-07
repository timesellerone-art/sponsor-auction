'use client';

import { useEffect } from 'react';
import { NICEPAY_SCRIPT_SRC } from '@/lib/payments/nicepay-shared';
import type { NicePayCheckoutPayload } from '@/types/payment';

declare global {
  interface Window {
    goPay?: (form: HTMLFormElement) => void;
    nicepaySubmit?: () => void;
    nicepayClose?: () => void;
  }
}

export const NICEPAY_FORM_ID = 'nicepay-webstd-form';

export function NicePayForm({
  checkout,
  formId = NICEPAY_FORM_ID,
}: {
  checkout: NicePayCheckoutPayload;
  formId?: string;
}) {
  useEffect(() => {
    window.nicepaySubmit = () => {
      const form = document.getElementById(formId);
      if (form instanceof HTMLFormElement) {
        form.submit();
      }
    };
    window.nicepayClose = () => {
      window.dispatchEvent(new Event('nicepay:close'));
    };
    if (document.querySelector('script[data-nicepay-webstd]')) {
      return;
    }
    const script = document.createElement('script');
    script.src = NICEPAY_SCRIPT_SRC;
    script.async = true;
    script.dataset.nicepayWebstd = '1';
    document.body.appendChild(script);
  }, [formId]);

  return (
    <form
      id={formId}
      name={formId}
      method="POST"
      action={checkout.returnUrl}
      acceptCharset="euc-kr"
      className="hidden"
    >
      <input type="hidden" name="PayMethod" value={checkout.payMethod} />
      <input type="hidden" name="GoodsName" value={checkout.goodsName} />
      <input type="hidden" name="Amt" value={checkout.amt} />
      <input type="hidden" name="MID" value={checkout.mid} />
      <input type="hidden" name="Moid" value={checkout.moid} />
      <input type="hidden" name="BuyerName" value={checkout.buyerName} />
      <input type="hidden" name="EdiDate" value={checkout.ediDate} />
      <input type="hidden" name="SignData" value={checkout.signData} />
      <input type="hidden" name="ReturnURL" value={checkout.returnUrl} />
      <input type="hidden" name="CharSet" value="utf-8" />
      <input type="hidden" name="GoodsCl" value="0" />
      <input type="hidden" name="TransType" value="0" />
    </form>
  );
}

export async function startNicePay(formId = NICEPAY_FORM_ID) {
  const form = document.getElementById(formId);
  if (!(form instanceof HTMLFormElement)) {
    throw new Error('나이스페이 결제 폼을 찾지 못했습니다.');
  }
  if (typeof window.goPay !== 'function') {
    await new Promise<void>((resolve, reject) => {
      const existing = document.querySelector('script[data-nicepay-webstd]');
      const wait = (script: HTMLScriptElement) => {
        if (typeof window.goPay === 'function') {
          resolve();
          return;
        }
        script.addEventListener('load', () => resolve(), { once: true });
        script.addEventListener('error', () => reject(new Error('나이스페이 스크립트를 불러오지 못했습니다.')), {
          once: true,
        });
      };
      if (existing instanceof HTMLScriptElement) {
        wait(existing);
        return;
      }
      const script = document.createElement('script');
      script.src = NICEPAY_SCRIPT_SRC;
      script.async = true;
      script.dataset.nicepayWebstd = '1';
      wait(script);
      document.body.appendChild(script);
    });
  }
  if (typeof window.goPay !== 'function') {
    throw new Error('나이스페이 결제창을 호출할 수 없습니다.');
  }
  window.goPay(form);
}
