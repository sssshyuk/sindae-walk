# 순천 신대지구 3D 산책 v2 — 에셋 출처 및 라이선스 (CREDITS)

모든 외부 PBR 텍스처, HDRI 하늘, 인체 베이스 메시, 지도 데이터는 무료 공개 라이선스(CC0 1.0 / ODbL / MIT)만을 사용하였으며, 저작권 사진·실제 상호·브랜드 로고는 일절 포함하지 않았습니다.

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

## Hero Character Face Texture (v3)
- **jeonha_v2.glb (Hero v3)**: Face albedo texture is camera/UV photo-projected in Blender directly from the owner's own reference character photo sheet (`/workspace/character_ref/ref_character_sheet.jpg`). All other meshes, PBR textures, HDRI skies, and libraries remain CC0 / MIT / Apache-2.0.

## 이번 변경
- 저장소에 포함된 [Three.js](https://github.com/mrdoob/three.js/blob/r170/LICENSE) 및 addons의 GTAOPass, SMAAPass, CSM, ShaderPass를 사용한다. Three.js는 MIT 라이선스다. 각 모듈의 원본 고지와 셰이더 주석은 그대로 두었다.
- 피부 미세 표면, 자전거, 맨홀, 전선, 전신주는 프로젝트 코드로 생성한다. 차량과 행인 변형은 위 기존 모델을 재사용한다. 별도 스캔이나 항공사진을 추가하지 않았다.
- 지도 원본은 [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)이다. 자료 조사 결과는 [DATA.md](DATA.md)에 기록했다.
