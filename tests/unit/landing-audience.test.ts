import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LANDING_GUIDE, LANDING_INTRO } from '../../src/components/home/landing-audience';

const FORBIDDEN = [
  '크리에이터 3~5명과 협업',
  '여러 크리에이터와 나누어',
  '다수의 인플루언서 분산 집행',
];

function allCopy() {
  return JSON.stringify({ LANDING_INTRO, LANDING_GUIDE });
}

describe('랜딩 역할별 소개 카피', () => {
  it('광고주/크리에이터 헤드라인과 다수 제안·선정 기준을 고정한다', () => {
    assert.equal(
      LANDING_INTRO.advertiser.headline,
      '표준 제작 단가와 제품 정보만 등록하면, 전담 크리에이터가 맞춤 숏폼을 제작합니다',
    );
    assert.equal(
      LANDING_INTRO.advertiser.sub,
      '제품 정보와 제작 패키지를 선택하면 AI가 촬영 가이드를 설계하고, 검증된 크리에이터 팀이 콘텐츠를 제작·납품합니다.',
    );
    assert.equal(LANDING_INTRO.advertiser.sub.includes('1명'), false);
    assert.equal(
      LANDING_INTRO.creator.headline,
      '내 채널에 어울리는 캠페인을 찾고, AI 제안서로 빠르게 스폰서십을 수주하세요',
    );
    assert.match(LANDING_GUIDE.advertiser.steps[1].title, /제작 용역 확정/);
    assert.match(LANDING_GUIDE.advertiser.steps[1].body, /개인 또는 팀/);
    assert.equal(LANDING_GUIDE.advertiser.steps[1].body.includes('1명'), false);
    assert.match(LANDING_GUIDE.creator.steps[1].body, /콘텐츠 제작 의뢰/);
    assert.match(LANDING_GUIDE.creator.steps[1].body, /개인 또는 팀/);
  });

  it('1:N 분할 매칭 표현을 사용하지 않는다', () => {
    const copy = allCopy();
    for (const phrase of FORBIDDEN) {
      assert.equal(copy.includes(phrase), false, phrase);
    }
  });
});
