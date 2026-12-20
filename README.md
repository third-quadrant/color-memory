# 색을 기억하다

잠깐 본 색을 기억해 재현하는 5라운드 게임입니다. 전체 색상·흑백·채도 모드를 플레이할 수 있으며, 최고 기록은 플레이한 브라우저에 저장됩니다.

**[게임 시작](https://third-quadrant.github.io/color-memory/)**

## 개발 및 게시

- Node.js 24에서 `npm ci`로 설치하고 `npm run dev`로 미리 봅니다. 색차와 점수 테스트는 `npm run test:color`로 실행합니다.
- `npm run build:pages`는 관리자 화면 없이 공개 게임을 `dist/`에 빌드합니다. GitHub Pages는 `gh-pages` 브랜치의 루트를 게시합니다. 코드 변경을 게시할 때는 새 `dist/` 결과물을 해당 브랜치에 반영합니다.
- 기본 주소를 자체 도메인으로 바꿀 때는 Pages의 도메인 설정과 빌드의 기본 경로, 링크 미리보기 주소를 함께 갱신해야 합니다.
