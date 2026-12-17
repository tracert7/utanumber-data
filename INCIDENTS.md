# 신곡·일본곡 TOP100 장애 사례와 예방 절차

기준일은 2026년 12월 18일이며 시각은 모두 한국 시간이다. 아래 사례는 데이터 서버에 해당한다. 일반 곡 검색과 기기별 별표 저장은 별도로 확인한다.

## 알림을 받으면

1. [갱신 실행 내역](https://github.com/tracert7/utanumber-data/actions/workflows/refresh.yml)에서 **맨 처음 실패한 단계**를 찾는다. 사전 검사가 실패하고 수집 단계가 건너뛰어졌다면 그 실행에서 TJ 응답 오류가 발생했다고 판단할 수 없다.
2. [공개 목록](https://tracert7.github.io/utanumber-data/discovery.json)의 `monthly.checkedAt`, `top100.checkedAt`, 집계 기간과 `errors`를 확인한다. HTTP 200이나 전체 파일의 갱신 시각만으로 두 목록의 성공을 판단하지 않는다.
3. [자동 점검](https://github.com/tracert7/utanumber-data/actions/workflows/health.yml)의 `updatedAt`과 공개 파일의 값을 비교한다. 배포 중에 실행된 점검이 이전 자료를 읽었다면 배포 **완료 뒤**에 같은 버전을 읽은 점검을 기준으로 본다.
4. 표기 관련 경고는 [검수 현황](https://tracert7.github.io/utanumber-data/title-research.json)의 `chartPending`과 `pending`에서 해당 TJ 번호를 찾는다. `requiresKorean: false`인 영문 제목은 필수 한글 표기 누락 수에서 제외한다.

## 실제 장애별 대응표

| 시기와 증상 | 원인 | 자동으로 확인하는 내용 | 다시 발생하면 |
| --- | --- | --- | --- |
| [11월 19일 신곡만 지연](https://github.com/tracert7/utanumber-data/actions/runs/44445161167/job/135295412035) | 폐기한 뜻풀이 사전의 필드가 남아 엄격한 형식 검사에서 탈락 | 예전 사전을 모의로 넣고 결과에 유출되지 않는지 검사 | 실패한 TJ 번호와 필드를 확인하고 구형 입력 경로를 수정한다. 형식 검사는 유지한다. |
| [11월 30일 배포 지연](https://github.com/tracert7/utanumber-data/actions/runs/46344395438) | 수집한 결과물이 Pages에서 즉시 보이지 않을 수 있음 | 업로드 ID·유효기간·버전 비교와 공개 파일 3개의 해시, MIME, CORS 검사 | 수집이 성공했다면 해당 결과물의 배포 단계부터 확인한다. 최신 공개본보다 오래된 결과물은 재배포하지 않는다. |
| [12월 초 코드 98](https://github.com/tracert7/utanumber-data/actions/runs/46682351316) | 월초에 당월 차트를 제공하지 않은 사례 | 제한된 대체 기간 조회와 실제 집계 기간 표시, 순위 100개 검증 | 이전 달 자료를 당월 순위로 표시하지 않는다. 401·403·429에는 대체 요청을 보내지 않는다. |
| [12월 3~7일 수집 전 검사 실패](https://github.com/tracert7/utanumber-data/actions/runs/47817918006) | 신곡이 늘면서 시험 곡 90216에 도달하기 전 조사 예산 소진 | 고정 시험 자료로 실제 검수 1회와 재시작 시 중복 조회 0회 검사 | 처리 횟수와 예산을 확인한다. 검증 대상은 고정하고 운영 한도를 임의로 늘리지 않는다. |
| 12월 11일 TOP100 한글 표기 60곡 누락 | 숨은 문자 57곡, 영화 버전 2곡, 별도 검수 1곡 | 보이지 않는 문자에 대한 대량 시험과 영화판·편집판 구분, 공개 앱용 한글 별칭 검사 | 원문과 저장된 가수·버전·곡명을 함께 대조한다. 새 제목을 추정하지 않는다. |
| [12월 16~18일 90264 이후 29회 연속 실패](https://github.com/tracert7/utanumber-data/actions/runs/49694596794/job/153076976602) | 출연진 표기 변경으로 검수 제목이 빠진 뒤 그 자료가 다음 사전 검사에 재사용됨 | 알려진 두 표기는 연결하고, 모르는 가수는 검수 대기로 분리한다. 원래 표기가 돌아온 다음 중복 없이 복구되는지도 확인한다. | 기존 한글 제목이 사라진 이유를 찾고 같은 녹음이라는 근거가 있을 때만 해당 곡의 검수 사전에 등록한다. |
| [예약 지연·누락](https://github.com/tracert7/utanumber-data/actions/workflows/recovery.yml) | 정기 실행이 늦거나 갱신이 배포까지 완료되지 않음 | 두 목록의 시각과 성공 기록을 회차별로 대조한다. 진행 중·차단·이미 완료·재시도 제한을 확인한다. | 회차 기록과 최근 실행을 먼저 확인한다. 자동 보충과 수동 수집을 겹쳐 실행하지 않는다. |

## 경고와 실패를 구분하는 법

- **검수 경고**가 있어도 검증된 TJ 번호와 순위, 수록일은 갱신한다. `lost-reviewed-korean`은 직전 자료에 있던 검수 표기가 사라진 경우다. `artist-changed`는 출연진, `title-or-version-changed`는 원제 또는 판본, `reviewed-alias-missing`은 그 외 별칭 누락을 먼저 대조한다. 이 경고는 변화가 생긴 회차에 남는다. 이후에는 대기 목록으로 추적한다.
- **새 미검수 곡**은 원제를 유지한다. TOP100의 미검수 일본어 제목은 즉시 `missing-top100-korean`으로 알린다. 24시간이 지나도 해결되지 않은 필수 제목은 `unresolved-top100-korean` 또는 `unresolved-monthly-korean` 경고에 포함한다. 이전 기록의 재조사 시각과 접근 차단은 유지한다.
- **데이터 오류**는 경고로 낮추지 않는다. 순위·번호·원제·가수·수록일과 목록별 증거가 일치해야 한다. TOP100이 99곡이면 이전 차트를 보존하고 정상 신곡만 갱신하며, 반대의 경우도 실패한 목록을 보존한다. 상태 파일이 손상되면 변경 없이 중단하고 저장본을 확인한다.
- **접근 차단**을 받으면 대상 출처 요청을 멈춘다. 차단 기록이나 운영 보존본을 지워서 해결하지 않는다. 데이터 서버의 마지막 성공 목록, 검수 대기열, 사용자 별표는 서로 다른 자료다.

## 수정 뒤 재발 방지 검사

1. 앱 소스 폴더에서 `npm run check`로 형식, 타입 및 단위 검사를 실행한다. 테스트 파일은 `tests/top100-korean.test.ts`, `tests/title-research-pipeline.test.ts`, `tests/discovery.test.ts`, `tests/cloud-health.test.ts`, `tests/tj-response.test.ts`, `tests/pages-delivery.test.ts`, `tests/schedule-recovery.test.ts`다.
2. 데이터 서버 패키지는 `npm run cloud:prepare -- --state <현재 저장본 경로> --out <새 폴더>`로 만들고 그 폴더에서 `npm ci --ignore-scripts`와 `npm test`를 실행한다. 운영 상태를 시험 입력에 섞지 않는다. 시험의 외부 호출 수는 0이어야 한다.
3. 배포 시 코드·검사 파일과 빌드 기록을 함께 대조한다. 운영 `state.json.gz`, 회차 기록, 인증 정보는 로컬 복사본으로 교체하지 않는다.
4. 공개 후 해당 버전의 두 목록, 검수 현황, 배포 내 검사와 독립 점검을 확인한다. 후속 감시가 완료 회차에 보충 요청을 보내지 않아야 한다. 한 번의 수동 성공과 하루 5회 정기 갱신을 구분한다.

새로 발견한 사례는 **발생 시각·실패 단계·영향 범위·정상본과의 차이·실패를 재현하는 입력·복구 후 확인 자료**를 남긴다. 새 검사가 실제 운영 목록의 특정 순위나 곡 수에 의존하지 않는지 확인한다.
