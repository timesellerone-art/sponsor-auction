import { NextResponse } from 'next/server';

const NO_STORE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
} as const;

export async function GET() {
  return NextResponse.json(
    {
      ok: false,
      errorCode: 'NICEPAY_RETURN_ONLY',
      errorMessage:
        '토스페이먼츠 웹훅은 사용하지 않습니다. 나이스페이 승인 결과는 /api/payments/nicepay/return 으로 수신합니다.',
    },
    { status: 410, headers: NO_STORE },
  );
}

export async function POST() {
  return GET();
}
