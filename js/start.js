// Choose a single Three.js build for the whole module graph, including addons.
// A renderer that fails after acquiring the canvas needs a fresh canvas and map.
(async function start() {
  const url = new URL(location.href);
  const requested = url.searchParams.get('renderer');
  let gpu = false;
  if (requested !== 'webgl' && navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter({powerPreference: 'high-performance'});
      // Don't prefer a CPU adapter on machines where WebGL has acceleration.
      gpu = !!adapter && (!adapter.info?.isFallbackAdapter || requested === 'webgpu');
    } catch (error) {
      console.warn('WebGPU adapter unavailable', error);
    }
  }
  const map = document.createElement('script');
  map.type = 'importmap';
  const core = './libs/three/' + (gpu ? 'three.webgpu.min.js' : 'three.module.min.js');
  map.textContent = JSON.stringify({imports: {
    'three': core,
    'three/tsl': core,
    'three/addons/': './libs/three/jsm/',
    'sindae/pipeline': gpu ? './js/gpu.js?v=5' : './js/finish.js?v=5',
  }});
  document.head.append(map);
  let retrying = false;
  function fail(error) {
    if (retrying) return;
    const message = document.getElementById('loaderMsg');
    if (gpu) {
      retrying = true;
      console.warn('Retrying with WebGL 2', error);
      message.textContent = 'WebGL 2로 다시 여는 중…';
      url.searchParams.set('renderer', 'webgl');
      location.replace(url.href);
    } else {
      console.error(error);
      message.textContent = '초기화 오류 · ' + error.message;
    }
  }
  try {
    const { startWalk } = await import('./main.js?v=6');
    await startWalk(fail);
  } catch (error) {
    fail(error);
  }
})();
