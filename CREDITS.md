# 순천 신대지구 3D 산책 — 에셋 출처 및 라이선스 (CREDITS)

지도, 인체 베이스, 재질, 코드에는 아래 출처별 조건이 적용됩니다. 주인공의 얼굴은 프로젝트 소유자가 제공한 사진에 기반하며 CC0 적용 대상에서 제외됩니다.

## 1. 지도 데이터
- **OpenStreetMap** (Overpass API, 순천시 해룡면 신대지구 관계 9539648)
  - 라이선스: Open Database License (ODbL) — © OpenStreetMap 기여자
  - 모든 상가 간판 및 아파트 동 번호(`101동~208동`)는 가상의 명칭입니다.

## 2. PBR 재질 및 HDRI 환경맵 (Poly Haven — CC0 1.0 Universal)
| 용도 | 에셋명 | 출처 | 라이선스 |
|---|---|---|---|
| 콘크리트 외벽 | `concrete_wall_008` | https://polyhaven.com/a/concrete_wall_008 | CC0 1.0 |
| 아파트 플라스터 외벽 | `plastered_wall_02` | https://polyhaven.com/a/plastered_wall_02 | CC0 1.0 |
| 아스팔트 도로 | `asphalt_02` | https://polyhaven.com/a/asphalt_02 | CC0 1.0 |
| 보도블록 | `concrete_pavers_02` | https://polyhaven.com/a/concrete_pavers_02 | CC0 1.0 |
| 빌라·상가 벽돌 | `red_brick_03` | https://polyhaven.com/a/red_brick_03 | CC0 1.0 |
| 공원 잔디 | `aerial_grass_rock` | https://polyhaven.com/a/aerial_grass_rock | CC0 1.0 |
| 청바지 데님 | `denim_fabric` | https://polyhaven.com/a/denim_fabric | CC0 1.0 |
| 후드티·의류 패브릭 | `fabric_pattern_07` | https://polyhaven.com/a/fabric_pattern_07 | CC0 1.0 |
| 낮 하늘 HDRI | `kloofendal_48d_partly_cloudy_puresky` | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | CC0 1.0 |
| 밤 하늘 HDRI | `dikhololo_night` | https://polyhaven.com/a/dikhololo_night | CC0 1.0 |

## 3. 3D 인체·소품·도구
- **MPFB2 v2.0.18** (MakeHuman Plugin for Blender, MakeHuman Community)
  - 출처: https://extensions.blender.org/add-ons/mpfb/
  - 에셋 라이선스: CC0 1.0 (주인공 전하 및 행인 3종 인체 베이스 메시 및 `game_engine` 리그)
- **차량 2종(세단·SUV) 및 3D 가로수 2종**: Blender 4.2.3 LTS로 자체 조형 제작
- **압축·렌더링 라이브러리**:
  - Three.js r170 (MIT)
  - Khronos KTX-Software `toktx` v4.4.2 / Basis Universal KTX2 (Apache-2.0)
  - Google Draco Geometry Compression (Apache-2.0)

## 4. 주인공의 얼굴과 보행 모델
- 원본 `models/jeonha_v2.glb`의 얼굴은 프로젝트 소유자가 제공한 인물 사진을 UV에 투영한 것입니다. 기존 파일을 보존했습니다. 사진의 별도 이용에는 원 권리자의 허락이 필요합니다.
- `models/jeonha_v3.glb`는 기존 모델에서 얼굴, 눈, 손, 피부와 모발 텍스처, 의류 재질을 재사용합니다. MPFB2와 Poly Haven 자료에는 위 CC0 조건이 적용됩니다. 체형과 헤어 카드, 후드티, 청바지, 운동화, 스키닝, 정지·출발·걷기·달리기 클립은 프로젝트에서 제작했습니다. 새 인체 스캔이나 외부 모션 캡처를 사용하지 않았습니다.
- 현재 렌더링하는 세단과 SUV는 `js/vehicles.js`에서 새로 생성합니다. 분전함, 볼라드, 화단과 가로등도 자체 모델입니다. 지물과 간판의 일부는 구도 검토용 설계를 따라 배치했으며 현장 실측값과 다를 수 있습니다.

## 5. 거리와 렌더링
- 저장소에 포함된 [Three.js](https://github.com/mrdoob/three.js/blob/r170/LICENSE) 및 addons의 GTAOPass, SMAAPass, CSM, ShaderPass를 사용한다. Three.js는 MIT 라이선스다. 각 모듈의 원본 고지와 셰이더 주석은 그대로 두었다.
- 피부 미세 표면, 자전거, 맨홀, 전선, 전신주는 프로젝트 코드로 생성한다. 행인 16명은 기존 인체 모델 3종을 변형했다. 별도 스캔이나 항공사진을 추가하지 않았다.
- 지도 원본은 [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)이다. 자료 조사 결과는 [DATA.md](DATA.md)에 기록했다.

## 6. WebGPU 렌더러
- [Three.js r170 공식 npm 배포본](https://www.npmjs.com/package/three/v/0.170.0)의 `build/three.webgpu.min.js`를 `libs/three/`에 그대로 넣었다. WebGPU 경로에서 같은 버전의 CSMShadowNode, GTAONode, SMAANode, BloomNode를 사용한다. 저작권은 © 2010–2024 three.js authors에 있으며 [MIT 라이선스 전문](libs/three/LICENSE)을 포함했다.
- 카메라의 차량 가림 처리, 머리카락과 후드티의 움직임, 노면 반사와 상가 창문용 TSL 코드는 이 프로젝트에서 작성했다. 비교 캡처에 보이는 [Real Tenjin Walk](https://real-tenjin-walk.vercel.app/)는 시각 검토용으로만 참고했다. 해당 사이트의 모델, 이미지와 코드는 배포 파일에 포함하지 않았다.

## 7. 표정과 헤어 보정
- 4단계의 `models/jeonha_v3.glb`는 앞서 사용한 얼굴 사진과 눈, 피부, 모발 텍스처를 유지했다. 눈꺼풀과 입 주변 형태, 앞머리와 관자놀이의 헤어 카드를 직접 조정했다. 시선, 눈 깜빡임과 피부의 거칠기 변화는 프로젝트 코드로 처리한다. 새 외부 사진이나 인물 자료를 추가하지 않았다.

## 8. 전체 화면 지도
- `data/district.json`은 프로젝트의 기존 OpenStreetMap 타일 16개에서 도로, 건물, 토지 이용과 하천 정보를 추려 m 단위로 반올림한 자료다. [© OpenStreetMap 기여자](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)을 따른다. 지도 안에 출처와 링크를 표시한다. 장소 이름과 이동 지점은 기존 게임의 `data/manifest.json`에 따른다.
