// Bundled standalone by scripts/build-bgremoval-bundle.js — never touched by
// Metro. Exposes removeBackground as a plain global so the app can load it
// via a <script> tag instead of an ES import (see src/lib/backgroundRemoval.ts).
import { removeBackground } from '@imgly/background-removal';

window.__peladaBgRemoval = { removeBackground };
