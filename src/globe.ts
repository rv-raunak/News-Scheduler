import * as THREE from 'three';

declare global {
  interface Window { updateGlobeStoryCount?: (count: number) => void }
}

const host = document.querySelector<HTMLElement>('#globe');
if (host) {
  try {
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.id = 'globe-canvas';
    renderer.domElement.setAttribute('aria-label', 'Three dimensional rotating story globe. Hold and drag to rotate; use the story controls below for keyboard navigation.');
    renderer.domElement.setAttribute('role', 'img');
    host.prepend(renderer.domElement);
    host.querySelector('.grid-svg')?.setAttribute('hidden', '');

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.z = 5.5;
    const globe = new THREE.Group();
    scene.add(globe);
    scene.add(new THREE.AmbientLight(0x8fcfff, 2.0));
    const keyLight = new THREE.PointLight(0x39f4ff, 42, 10);
    keyLight.position.set(-2.5, 2.4, 4);
    scene.add(keyLight);
    const pinkLight = new THREE.PointLight(0xff37d8, 16, 8);
    pinkLight.position.set(2.2, -1.8, -2.8);
    scene.add(pinkLight);

    const radius = 1.48;
    const ocean = new THREE.Mesh(
      new THREE.SphereGeometry(radius - 0.012, 64, 48),
      new THREE.MeshPhongMaterial({ color: 0x0a2340, emissive: 0x06182c, shininess: 24, specular: 0x42dff7 }),
    );
    globe.add(ocean);

    const gridPositions: number[] = [];
    const addLoop = (points: THREE.Vector3[]) => {
      for (let i = 0; i < points.length; i++) {
        const next = (i + 1) % points.length;
        gridPositions.push(points[i]!.x, points[i]!.y, points[i]!.z, points[next]!.x, points[next]!.y, points[next]!.z);
      }
    };
    for (let latitude = -75; latitude <= 75; latitude += 15) {
      const lat = THREE.MathUtils.degToRad(latitude);
      const points: THREE.Vector3[] = [];
      for (let step = 0; step < 96; step++) {
        const lon = (step / 96) * Math.PI * 2;
        points.push(new THREE.Vector3(radius * Math.cos(lat) * Math.sin(lon), radius * Math.sin(lat), radius * Math.cos(lat) * Math.cos(lon)));
      }
      addLoop(points);
    }
    for (let longitude = 0; longitude < 180; longitude += 15) {
      const lon = THREE.MathUtils.degToRad(longitude);
      const points: THREE.Vector3[] = [];
      for (let step = 0; step <= 96; step++) {
        const lat = -Math.PI / 2 + (step / 96) * Math.PI;
        points.push(new THREE.Vector3(radius * Math.cos(lat) * Math.sin(lon), radius * Math.sin(lat), radius * Math.cos(lat) * Math.cos(lon)));
      }
      addLoop(points);
    }
    const gridGeometry = new THREE.BufferGeometry();
    gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPositions, 3));
    globe.add(new THREE.LineSegments(gridGeometry, new THREE.LineBasicMaterial({ color: 0x53eaf7, transparent: true, opacity: 0.52 })));

    const orbitMaterial = new THREE.MeshBasicMaterial({ color: 0xff4ad8, transparent: true, opacity: 0.42 });
    const orbit = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.006, 5, 160), orbitMaterial);
    orbit.rotation.set(0.45, 0.3, -0.32);
    scene.add(orbit);
    const orbit2 = new THREE.Mesh(new THREE.TorusGeometry(2.08, 0.004, 5, 160), new THREE.MeshBasicMaterial({ color: 0xb8ff63, transparent: true, opacity: 0.32 }));
    orbit2.rotation.set(-0.5, 0.2, 0.65);
    scene.add(orbit2);

    const markerMeshes: THREE.Mesh[] = [];
    const markerColors = [0x48f5ff, 0xff4ad8, 0xb8ff63, 0x48f5ff, 0xff4ad8];
    const markerCoords: Array<[number, number]> = [[-0.9, 0.2], [0.5, 0.68], [1.0, -0.25], [-0.35, -0.72], [1.3, 0.18]];
    const markerGroup = new THREE.Group();
    globe.add(markerGroup);

    function updateMarkers(count: number) {
      for (const mesh of markerMeshes) markerGroup.remove(mesh);
      markerMeshes.length = 0;
      for (let index = 0; index < Math.min(count, 5); index++) {
        const [longitude, latitude] = markerCoords[index]!;
        const color = markerColors[index]!;
        const marker = new THREE.Mesh(
          new THREE.SphereGeometry(0.052, 16, 12),
          new THREE.MeshBasicMaterial({ color, toneMapped: false }),
        );
        marker.position.set(
          (radius + 0.035) * Math.cos(latitude) * Math.sin(longitude),
          (radius + 0.035) * Math.sin(latitude),
          (radius + 0.035) * Math.cos(latitude) * Math.cos(longitude),
        );
        marker.userData.storyIndex = index;
        const halo = new THREE.Mesh(
          new THREE.SphereGeometry(0.095, 14, 10),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.24, depthWrite: false }),
        );
        marker.add(halo);
        markerGroup.add(marker);
        markerMeshes.push(marker);
      }
    }
    window.updateGlobeStoryCount = updateMarkers;
    updateMarkers(document.querySelectorAll('#markers button').length);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;
    let velocityX = 0;
    let velocityY = 0;
    function setPointer(event: PointerEvent) {
      const bounds = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
      pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
    }
    renderer.domElement.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      dragging = true;
      moved = false;
      lastX = event.clientX;
      lastY = event.clientY;
      velocityX = 0;
      velocityY = 0;
      renderer.domElement.setPointerCapture(event.pointerId);
      renderer.domElement.style.cursor = 'grabbing';
    });
    renderer.domElement.addEventListener('pointermove', (event) => {
      if (dragging) {
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
        velocityX = dx * 0.006;
        velocityY = dy * 0.006;
        globe.rotation.y += velocityX;
        globe.rotation.x = THREE.MathUtils.clamp(globe.rotation.x + velocityY, -1.2, 1.2);
        lastX = event.clientX;
        lastY = event.clientY;
      } else {
        setPointer(event);
        renderer.domElement.style.cursor = raycaster.intersectObjects(markerMeshes, false).length ? 'pointer' : 'grab';
      }
    });
    const endDrag = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      renderer.domElement.style.cursor = 'grab';
      if (!moved) {
        setPointer(event);
        const hit = raycaster.intersectObjects(markerMeshes, false)[0];
        if (hit) window.dispatchEvent(new CustomEvent('news-marker-click', { detail: hit.object.userData.storyIndex }));
      }
    };
    renderer.domElement.addEventListener('pointerup', endDrag);
    renderer.domElement.addEventListener('pointercancel', () => { dragging = false; renderer.domElement.style.cursor = 'grab'; });

    const resize = () => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(host);
    resize();
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function animate() {
      requestAnimationFrame(animate);
      if (!dragging) {
        if (!reduceMotion) globe.rotation.y += 0.0015;
        globe.rotation.y += velocityX;
        globe.rotation.x = THREE.MathUtils.clamp(globe.rotation.x + velocityY, -1.2, 1.2);
        velocityX *= 0.94;
        velocityY *= 0.94;
      }
      orbit.rotation.y += 0.001;
      orbit2.rotation.x -= 0.0007;
      renderer.render(scene, camera);
    }
    animate();
  } catch (error) {
    console.error('3D globe unavailable; showing the static grid fallback.', error);
  }
}
