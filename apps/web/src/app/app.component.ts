import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, OnDestroy, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ActivitySpot, LAYOUTS, Layout, Room } from './home-layouts';
import { HttpClient } from '@angular/common/http';
import { timeout } from 'rxjs';

const FURNITURE_FILES: Record<string, string> = {
  sofa: 'Sofa_01/1k/Sofa_01_1k.gltf', armchair: 'ArmChair_01/1k/ArmChair_01_1k.gltf', coffeeTable: 'CoffeeTable_01/1k/CoffeeTable_01_1k.gltf',
  bed: 'GothicBed_01/1k/GothicBed_01_1k.gltf', desk: 'SchoolDesk_01/1k/SchoolDesk_01_1k.gltf', deskChair: 'SchoolChair_01/1k/SchoolChair_01_1k.gltf',
  diningTable: 'dining_table/1k/dining_table_1k.gltf', diningChair: 'dining_chair_02/1k/dining_chair_02_1k.gltf', sideTable: 'WoodenTable_01/1k/WoodenTable_01_1k.gltf'
};

@Component({ selector: 'wifi-root', standalone: true, imports: [CommonModule, FormsModule], templateUrl: './app.component.html' })
export class AppComponent implements AfterViewInit, OnDestroy {
  @ViewChild('viewport', { static: true }) viewport!: ElementRef<HTMLDivElement>;
  layouts = LAYOUTS; layout = LAYOUTS[1]; activities: ActivitySpot[] = [
    { id: 1, name: 'Video calls', icon: '◉', x: 7.1, z: 2.3, floor: 0 }, { id: 2, name: 'Study desk', icon: '⌁', x: 7.4, z: 6.1, floor: 0 }, { id: 3, name: 'TV corner', icon: '▣', x: 1.2, z: 1.5, floor: 0 }
  ];
  router = { x: 4.2, z: 3.4, floor: 0 };
  currentFloor = 0; band = '5 GHz'; addSpotMode = false; showCoverage = true; bestResult = false; isFinding = false; toast = '';
  roomScores: { room: Room; dbm: number; label: string; color: string }[] = [];
  coverage = 0; avgSignal = -58; weakCount = 0; apiState = 'Connecting';
  private scene!: THREE.Scene; camera!: THREE.PerspectiveCamera; private renderer!: THREE.WebGLRenderer; controls!: OrbitControls;
  private house = new THREE.Group(); private signalLayer = new THREE.Group(); private markers = new THREE.Group(); private routerObject!: THREE.Group;
  private furnitureLoader = new GLTFLoader();
  private furnitureTemplates = new Map<string, THREE.Group>();
  private furnitureRequests = new Map<string, Promise<THREE.Group | null>>();
  private raycaster = new THREE.Raycaster(); private pointer = new THREE.Vector2(); private floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private draggingRouter = false; private resizeObserver?: ResizeObserver; private animationId = 0;
  private simTimer?: ReturnType<typeof setTimeout>; private toastTimer?: ReturnType<typeof setTimeout>; private lastAlertKey = '';
  private api = '/api';
  constructor(private http: HttpClient, private cdr: ChangeDetectorRef) {}
  ngAfterViewInit(): void { this.initScene(); this.buildHouse(); this.calculateScores(); this.checkApi(); this.cdr.detectChanges(); }
  ngOnDestroy(): void { cancelAnimationFrame(this.animationId); if (this.simTimer) clearTimeout(this.simTimer); if (this.toastTimer) clearTimeout(this.toastTimer); this.resizeObserver?.disconnect(); this.renderer?.dispose(); }
  selectLayout(id: string): void {
    this.layout = this.layouts.find(item => item.id === id) ?? this.layouts[1]; this.currentFloor = 0;
    this.router = this.layout.id === '1bhk' ? { x: 4.1, z: 3.4, floor: 0 } : this.layout.id === 'duplex' ? { x: 4.5, z: 2, floor: 0 } : { x: 4.2, z: 3.4, floor: 0 };
    this.activities = this.defaultActivities(); this.bestResult = false; this.buildHouse(); this.calculateScores();
  }
  defaultActivities(): ActivitySpot[] {
    if (this.layout.id === 'duplex') return [{ id: 1, name: 'Video calls', icon: '◉', x: 7.2, z: 2.2, floor: 1 }, { id: 2, name: 'Study desk', icon: '⌁', x: 6.8, z: 1.7, floor: 1 }, { id: 3, name: 'TV corner', icon: '▣', x: 2, z: 1.5, floor: 0 }];
    if (this.layout.id === '1bhk') return [{ id: 1, name: 'Video calls', icon: '◉', x: 6.7, z: 1.8, floor: 0 }, { id: 2, name: 'Study desk', icon: '⌁', x: 6.7, z: 5.6, floor: 0 }, { id: 3, name: 'TV corner', icon: '▣', x: 1.2, z: 1.5, floor: 0 }];
    return [{ id: 1, name: 'Video calls', icon: '◉', x: 7.1, z: 2.3, floor: 0 }, { id: 2, name: 'Study desk', icon: '⌁', x: 7.4, z: 6.1, floor: 0 }, { id: 3, name: 'TV corner', icon: '▣', x: 1.2, z: 1.5, floor: 0 }];
  }
  setFloor(floor: number): void { this.currentFloor = floor; this.camera.position.set(11, 13, 15); this.controls.target.set(4.6, floor * 3.5, 4); this.controls.update(); }
  toggleAddSpot(): void { this.addSpotMode = !this.addSpotMode; this.setToast(this.addSpotMode ? 'Click the floor to mark a spot' : 'Spot marking off'); }
  removeSpot(id: number): void { this.activities = this.activities.filter(item => item.id !== id); this.buildMarkers(); this.calculateScores(); }
  moveRouter(x: number, z: number, floor = this.currentFloor, isBest = false): void {
    this.router = { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, floor };
    this.bestResult = isBest;
    this.updateRouterPosition();
    this.updateSignal();
    this.calculateScores();
    this.cdr.detectChanges();
  }
  findBestSpot(): void {
    if (this.isFinding) return;
    this.isFinding = true;
    this.bestResult = false;
    this.cdr.detectChanges();
    const payload = { layoutId: this.layout.id, rooms: this.layout.rooms, router: this.router, activities: this.activities, band: this.band };
    this.http.post<any>(`${this.api}/recommend`, payload).pipe(timeout(5000)).subscribe({
      next: result => {
        if (result && Number.isFinite(Number(result.x)) && Number.isFinite(Number(result.z))) {
          this.applyRecommendation(result);
        } else {
          this.localRecommendation();
        }
      },
      error: () => {
        this.localRecommendation();
      }
    });
  }
  private applyRecommendation(result: any): void {
    const x = Number(result.x);
    const z = Number(result.z);
    const floor = Number.isFinite(Number(result.floor)) ? Number(result.floor) : this.router.floor;
    this.currentFloor = floor;
    this.isFinding = false;
    this.moveRouter(x, z, floor, true);
    if (this.layout.floors > 1) this.setFloor(floor);
    const roomName = this.roomAt(x, z, floor);
    const detail = result.improvement ? ` · ${result.improvement}` : '';
    this.setToast(`Sweet spot in ${roomName}${detail}`);
    this.cdr.detectChanges();
    this.http.post(`${this.api}/projects`, { layoutId: this.layout.id, router: this.router, activities: this.activities, band: this.band, recommendation: result }).subscribe({ error: () => {} });
  }
  private localRecommendation(): void {
    const beforeCoverage = this.coverage;
    const beforeAvg = this.avgSignal;
    let best = { ...this.router }, bestScore = -Infinity;
    const rooms = this.layout.rooms;
    const floors = [...new Set(rooms.map(r => r.floor))];
    const avgCx = rooms.reduce((s, r) => s + r.x + r.w / 2, 0) / Math.max(1, rooms.length);
    const avgCz = rooms.reduce((s, r) => s + r.z + r.d / 2, 0) / Math.max(1, rooms.length);
    for (const floor of floors) {
      const floorRooms = rooms.filter(r => r.floor === floor);
      const maxX = Math.max(...floorRooms.map(r => r.x + r.w), 9);
      const maxZ = Math.max(...floorRooms.map(r => r.z + r.d), 9);
      for (let x = 0.5; x < maxX; x += 0.35) {
        for (let z = 0.5; z < maxZ; z += 0.35) {
          if (!floorRooms.some(r => x >= r.x && x <= r.x + r.w && z >= r.z && z <= r.z + r.d)) continue;
          const candidate = { x, z, floor };
          const roomStrengths = rooms.map(r => this.calcSignalFrom(r.x + r.w / 2, r.z + r.d / 2, r.floor, candidate));
          const spotStrengths = this.activities.map(s => this.calcSignalFrom(s.x, s.z, s.floor, candidate));
          const utility = (spotStrengths.reduce((a, b) => a + b, 0) / Math.max(1, spotStrengths.length)) * 1.75
            + roomStrengths.reduce((total, dbm) => total + (dbm >= -67 ? 7 : 0) + dbm * 0.11, 0) / Math.max(1, roomStrengths.length);
          const centerBias = Math.hypot(x - avgCx, z - avgCz);
          const score = utility - centerBias * 0.05;
          if (score > bestScore) { bestScore = score; best = candidate; }
        }
      }
    }
    this.currentFloor = best.floor;
    this.isFinding = false;
    this.moveRouter(best.x, best.z, best.floor, true);
    if (this.layout.floors > 1) this.setFloor(best.floor);
    const roomName = this.roomAt(best.x, best.z, best.floor);
    const covDelta = this.coverage - beforeCoverage;
    const dbmDelta = this.avgSignal - beforeAvg;
    const summary = covDelta > 0
      ? `+${covDelta}% estimated coverage`
      : dbmDelta > 0
        ? `+${dbmDelta} dBm stronger at your spots`
        : `${this.coverage}% home coverage`;
    this.setToast(`Sweet spot in ${roomName} · ${summary}`);
    this.cdr.detectChanges();
  }
  private roomAt(x: number, z: number, floor: number): string {
    return this.layout.rooms.find(r => r.floor === floor && x >= r.x && x <= r.x + r.w && z >= r.z && z <= r.z + r.d)?.name ?? 'your home';
  }
  calcSignal(x: number, z: number, floor: number): number {
    return this.calcSignalFrom(x, z, floor, this.router);
  }
  private calcSignalFrom(x: number, z: number, floor: number, router: { x: number; z: number; floor: number }): number {
    const freqLoss = this.band === '2.4 GHz' ? 0 : this.band === '6 GHz' ? 8 : 4;
    const d = Math.max(0.8, Math.hypot(x - router.x, z - router.z, (floor - router.floor) * 3.5));
    let value = -37 - 20 * Math.log10(d) - freqLoss;
    for (const room of this.layout.rooms) if (room.floor === floor && this.isBetweenWalls(router, { x, z, floor }, room)) value -= room.kind === 'bath' ? 8 : room.kind === 'bed' ? 3 : 2;
    if (floor !== router.floor) value -= 13;
    return Math.max(-90, Math.min(-30, value));
  }
  private isBetweenWalls(a: {x:number;z:number;floor:number}, b: {x:number;z:number;floor:number}, room: Room): boolean {
    const cx = room.x + room.w / 2, cz = room.z + room.d / 2;
    const t = ((cx-a.x)*(b.x-a.x) + (cz-a.z)*(b.z-a.z)) / (Math.pow(b.x-a.x,2)+Math.pow(b.z-a.z,2)+0.001);
    const px = a.x + t*(b.x-a.x), pz = a.z + t*(b.z-a.z);
    return t > 0.08 && t < 0.92 && px > room.x && px < room.x+room.w && pz > room.z && pz < room.z+room.d;
  }
  calculateScores(): void {
    this.roomScores = this.layout.rooms.map(room => { const dbm = this.calcSignal(room.x+room.w/2, room.z+room.d/2, room.floor); return { room, dbm: Math.round(dbm), label: dbm > -55 ? 'Excellent' : dbm > -67 ? 'Good' : dbm > -75 ? 'Fair' : 'Weak', color: this.signalColor(dbm) }; });
    this.weakCount = this.roomScores.filter(item => item.dbm < -67).length;
    this.avgSignal = Math.round(this.activities.reduce((sum, spot) => sum + this.calcSignal(spot.x, spot.z, spot.floor), 0) / Math.max(1, this.activities.length));
    this.coverage = Math.round((this.roomScores.filter(item => item.dbm >= -67).length / Math.max(1, this.roomScores.length)) * 100);
    if (this.scene) this.updateSignal();
    if (this.scene) this.queueApiSimulation();
  }
  private queueApiSimulation(): void {
    if (this.simTimer) clearTimeout(this.simTimer);
    this.simTimer = setTimeout(() => {
      const model = { layoutId: this.layout.id, rooms: this.layout.rooms, router: this.router, activities: this.activities, band: this.band };
      this.http.post<any>(`${this.api}/simulate`, model).pipe(timeout(5000)).subscribe({ next: result => {
        if (Array.isArray(result?.rooms)) this.roomScores = this.roomScores.map(local => { const server = result.rooms.find((r: any) => r.id === local.room.id); return server ? { ...local, dbm: server.dbm, label: server.verdict, color: this.signalColor(server.dbm) } : local; });
        if (Number.isFinite(result?.coverage)) this.coverage = result.coverage; if (Number.isFinite(result?.averageDbm)) this.avgSignal = result.averageDbm; this.weakCount = this.roomScores.filter(item => item.dbm < -67).length; this.apiState = 'Live';
        this.cdr.detectChanges();
        const alertKey = this.layout.id; if ((result.coverage < 60 || this.weakCount > 0) && alertKey !== this.lastAlertKey) { this.lastAlertKey = alertKey; this.http.post(`${this.api}/alerts/coverage`, { layoutId: this.layout.id, coverage: result.coverage, rooms: result.rooms }).subscribe({ error: () => {} }); }
      }, error: () => { this.apiState = 'Local mode'; this.cdr.detectChanges(); } });
    }, 300);
  }
  private signalColor(dbm: number): string { return dbm >= -52 ? '#39c98a' : dbm >= -64 ? '#aad75c' : dbm >= -73 ? '#f5b74d' : '#f17769'; }
  private checkApi(): void { this.http.get(`${this.api}/health`).pipe(timeout(5000)).subscribe({ next: () => { this.apiState = 'Live'; this.cdr.detectChanges(); }, error: () => { this.apiState = 'Local mode'; this.cdr.detectChanges(); } }); }
  setToast(message: string): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toast = message;
    this.cdr.detectChanges();
    this.toastTimer = setTimeout(() => { this.toast = ''; this.cdr.detectChanges(); }, 3400);
  }

  private initScene(): void {
    const el = this.viewport.nativeElement; this.scene = new THREE.Scene(); this.scene.background = new THREE.Color('#e9e5dc');
    this.camera = new THREE.PerspectiveCamera(36, el.clientWidth / el.clientHeight, 0.1, 100); this.camera.position.set(12, 14, 16);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false }); this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); this.renderer.setSize(el.clientWidth, el.clientHeight); this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap; this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.08; el.appendChild(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement); this.controls.enableDamping = true; this.controls.dampingFactor = .065; this.controls.target.set(4.5, 0, 4); this.controls.maxPolarAngle = Math.PI * 0.48; this.controls.minDistance = 8; this.controls.maxDistance = 28;
    this.scene.add(new THREE.HemisphereLight(0xfffbf2, 0x827768, 1.9), new THREE.AmbientLight(0xfff5e8, .55)); const sun = new THREE.DirectionalLight(0xffefcf, 3.3); sun.position.set(-5, 14, 8); sun.castShadow = true; sun.shadow.mapSize.set(1536, 1536); sun.shadow.camera.left = -14; sun.shadow.camera.right = 14; sun.shadow.camera.top = 14; sun.shadow.camera.bottom = -14; this.scene.add(sun);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: '#ddd8ce', roughness: .96 })); ground.rotation.x = -Math.PI/2; ground.position.y = -0.2; ground.receiveShadow = true; this.scene.add(ground);
    this.scene.add(this.house, this.signalLayer, this.markers); this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown); this.renderer.domElement.addEventListener('pointermove', this.onPointerMove); this.renderer.domElement.addEventListener('pointerup', this.onPointerUp);
    this.resizeObserver = new ResizeObserver(() => { const w = el.clientWidth, h = el.clientHeight; this.camera.aspect = w/h; this.camera.updateProjectionMatrix(); this.renderer.setSize(w,h); }); this.resizeObserver.observe(el);
    const animate = () => { this.animationId = requestAnimationFrame(animate); this.controls.update(); this.renderer.render(this.scene, this.camera); }; animate();
  }
  private clearGroup(group: THREE.Group): void {
    while (group.children.length) {
      const child = group.children.pop()!;
      child.traverse(obj => {
        if (!(obj instanceof THREE.Mesh) || obj.userData['sharedAsset']) return;
        obj.geometry.dispose();
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        materials.forEach(material => {
          Object.values(material).forEach(value => { if (value instanceof THREE.Texture) value.dispose(); });
          material.dispose();
        });
      });
    }
  }
  private makeFloorMaterial(room: Room): THREE.MeshStandardMaterial {
    if (room.kind === 'balcony' || room.kind === 'bath') return new THREE.MeshStandardMaterial({ color: room.kind === 'bath' ? '#d4d0c7' : '#c7c6b6', roughness: .82 });
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 512;
    const ctx = canvas.getContext('2d')!; const boards = ['#d1b895', '#c9ae88', '#d9c5a5', '#c4a981', '#d4bd9a'];
    ctx.fillStyle = '#cdb38f'; ctx.fillRect(0, 0, 512, 512);
    for (let row = 0; row < 12; row++) {
      const h = 42 + (row % 3) * 2, y = row * 43;
      let x = row % 2 ? -90 : -20;
      while (x < 512) {
        const width = 105 + ((row * 37 + Math.round(x)) % 80);
        ctx.fillStyle = boards[(row + Math.round(x / 30) + 10) % boards.length]; ctx.fillRect(x + 1, y + 1, width - 2, h - 2);
        ctx.strokeStyle = 'rgba(91,66,43,.09)'; ctx.lineWidth = 1;
        for (let g = 0; g < 4; g++) { ctx.beginPath(); const gy = y + 7 + g * 8; ctx.moveTo(x + 7, gy); ctx.bezierCurveTo(x + width * .3, gy - 2, x + width * .65, gy + 2, x + width - 8, gy); ctx.stroke(); }
        x += width;
      }
    }
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    return new THREE.MeshStandardMaterial({ map: texture, roughness: .82, metalness: 0 });
  }
  private addRoomLight(room: Room, floorY: number): void {
    const lamp = new THREE.PointLight(0xffd9a6, 3.1, 6.2, 2); lamp.position.set(room.x + room.w * .5, floorY + 2.35, room.z + room.d * .5); lamp.castShadow = false; this.house.add(lamp);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(.13, .23, .12, 20), new THREE.MeshStandardMaterial({ color: '#ead9bd', roughness: .7, emissive: '#9a7041', emissiveIntensity: .14 })); shade.position.copy(lamp.position); shade.castShadow = true; this.house.add(shade);
  }
  private buildHouse(): void {
    if (!this.scene) return; this.clearGroup(this.house); const yStep = 3.5;
    for (let f=0; f<this.layout.floors; f++) {
      const rooms = this.layout.rooms.filter(r => r.floor === f);
      for (const room of rooms) {
        const floor = new THREE.Mesh(new THREE.BoxGeometry(room.w, 0.12, room.d), this.makeFloorMaterial(room)); floor.position.set(room.x+room.w/2, f*yStep, room.z+room.d/2); floor.receiveShadow = true; floor.userData['room'] = room.id; this.house.add(floor);
        this.addWall(room.x, room.z, room.w, 0.13, f*yStep, true); this.addWall(room.x, room.z+room.d, room.w, 0.13, f*yStep, true); this.addWall(room.x, room.z, room.d, 0.13, f*yStep, false); this.addWall(room.x+room.w, room.z, room.d, 0.13, f*yStep, false);
        const label = this.makeLabel(room.name.toUpperCase()); label.position.set(room.x+room.w/2, f*yStep+0.15, room.z+room.d/2); this.house.add(label);
        this.addFurniture(room, f*yStep);
        this.addRoomLight(room, f*yStep);
      }
    }
    this.createRouter(); this.updateRouterPosition(); this.buildMarkers(); this.updateSignal();
    this.camera.position.set(12, this.layout.floors === 2 ? 17 : 14, 16); this.controls.target.set(4.6, this.layout.floors === 2 ? 2 : 0, 4); this.controls.update();
  }
  private addWall(x: number, z: number, length: number, thickness: number, y: number, horizontal: boolean): void {
    const wallHeight = 1.42;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(horizontal ? length : thickness, wallHeight, horizontal ? thickness : length), new THREE.MeshStandardMaterial({ color: '#eee8dd', roughness: .86 }));
    wall.position.set(x+(horizontal?length/2:0), y+wallHeight/2+.06, z+(horizontal?0:length/2)); wall.castShadow = true; wall.receiveShadow = true; this.house.add(wall);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(horizontal ? length+.025 : thickness+.025, .075, horizontal ? thickness+.025 : length+.025), new THREE.MeshStandardMaterial({ color: '#c8b79f', roughness: .72 }));
    trim.position.set(wall.position.x, y+wallHeight+.095, wall.position.z); trim.castShadow = true; this.house.add(trim);
  }
  private addFurniture(room: Room, floorY: number): void {
    if (room.kind === 'living') {
      this.addRealFurniture('sofa', room.x + room.w*.52, room.z + room.d*.24, Math.min(2.25, room.w*.52), .94, floorY);
      this.addRealFurniture('coffeeTable', room.x + room.w*.53, room.z + room.d*.59, 1.25, .72, floorY);
      this.addRealFurniture('armchair', room.x + room.w*.16, room.z + room.d*.58, .88, .85, floorY, Math.PI/2);
      this.addTV(room, floorY);
    }
    if (room.kind === 'bed') {
      this.addRealFurniture('bed', room.x + room.w*.52, room.z + room.d*.5, Math.min(1.85, room.w*.58), Math.min(2.18, room.d*.62), floorY);
      this.addProxyBox(room.x + room.w*.14, floorY+.36, room.z + room.d*.24, .42, .68, .42, '#a9825e', Math.PI/2);
    }
    if (room.kind === 'kitchen') {
      this.addRealFurniture('diningTable', room.x + room.w*.51, room.z + room.d*.5, Math.min(1.7, room.w*.58), Math.min(.95, room.d*.34), floorY);
      this.addRealFurniture('diningChair', room.x + room.w*.23, room.z + room.d*.49, .58, .58, floorY, Math.PI/2);
      this.addRealFurniture('diningChair', room.x + room.w*.79, room.z + room.d*.49, .58, .58, floorY, -Math.PI/2);
      this.addProxyBox(room.x + room.w*.5, floorY+.48, room.z + room.d*.09, room.w*.76, .54, .44, '#d9d3c7');
    }
    if (room.kind === 'study') {
      this.addRealFurniture('desk', room.x + room.w*.54, room.z + room.d*.69, Math.min(1.28, room.w*.48), .78, floorY);
      this.addRealFurniture('deskChair', room.x + room.w*.54, room.z + room.d*.42, .58, .58, floorY, Math.PI);
      this.addRealFurniture('sideTable', room.x + room.w*.16, room.z + room.d*.72, .62, .45, floorY);
    }
  }
  private addProxyBox(x: number, y: number, z: number, width: number, height: number, depth: number, color: string, rotation = 0): void {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), new THREE.MeshStandardMaterial({ color, roughness: .72 }));
    mesh.position.set(x, y, z); mesh.rotation.y = rotation; mesh.castShadow = true; mesh.receiveShadow = true; this.house.add(mesh);
  }
  private makeFurnitureProxy(asset: string, width: number, depth: number): THREE.Group {
    const group = new THREE.Group(); const wood = new THREE.MeshStandardMaterial({ color: '#a17a55', roughness: .7 }); const fabric = new THREE.MeshStandardMaterial({ color: asset === 'sofa' ? '#85978a' : '#e7dcc8', roughness: .92 });
    const box = (w:number,h:number,d:number,x:number,y:number,z:number,material:THREE.Material) => { const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material); mesh.position.set(x,y,z); mesh.castShadow=true; mesh.receiveShadow=true; group.add(mesh); };
    if (asset === 'sofa' || asset === 'armchair') {
      const seatW=width*.78, seatD=depth*.72; box(seatW,.2,seatD,0,.42,0,fabric); box(seatW,.52,.16,0,.68,-seatD*.39,fabric); box(.16,.42,seatD,-width*.42,.54,0,wood); box(.16,.42,seatD,width*.42,.54,0,wood);
    } else if (asset === 'bed') { box(width,.25,depth,0,.28,0,wood); box(width*.95,.18,depth*.84,0,.49,0,fabric); box(width,.72,.12,0,.52,-depth*.48,wood); box(width*.36,.1,.24,-width*.24,.66,-depth*.3,fabric); box(width*.36,.1,.24,width*.24,.66,-depth*.3,fabric); }
    else { box(width,.1,depth,0,.72,0,wood); for(const sx of [-1,1])for(const sz of [-1,1])box(.055,.68,.055,sx*width*.43,.36,sz*depth*.4,wood); }
    return group;
  }
  private loadFurnitureTemplate(asset: string): Promise<THREE.Group | null> {
    const cached=this.furnitureTemplates.get(asset); if(cached)return Promise.resolve(cached);
    const pending=this.furnitureRequests.get(asset); if(pending)return pending;
    const filename=FURNITURE_FILES[asset]; if(!filename)return Promise.resolve(null);
    const request=this.furnitureLoader.loadAsync(`/assets/models/polyhaven/${filename}`).then(gltf=>{const template=gltf.scene;this.furnitureTemplates.set(asset,template);return template;}).catch(error=>{console.warn(`Furniture model ${asset} could not load; using the local proxy.`,error);return null;});
    this.furnitureRequests.set(asset,request); return request;
  }
  private addRealFurniture(asset: string, x: number, z: number, targetWidth: number, targetDepth: number, floorY: number, rotation = 0): void {
    const anchor=new THREE.Group(); anchor.position.set(x,floorY+.075,z); anchor.rotation.y=rotation; anchor.userData['assetKey']=asset;
    anchor.add(this.makeFurnitureProxy(asset,targetWidth,targetDepth)); this.house.add(anchor);
    this.loadFurnitureTemplate(asset).then(template=>{
      if(!template || anchor.parent!==this.house)return;
      this.clearGroup(anchor);
      const model=template.clone(true); model.traverse(object=>{if(object instanceof THREE.Mesh){object.userData['sharedAsset']=true;object.castShadow=true;object.receiveShadow=true;}});
      model.updateMatrixWorld(true); const bounds=new THREE.Box3().setFromObject(model), size=bounds.getSize(new THREE.Vector3()), center=bounds.getCenter(new THREE.Vector3());
      const fit=Math.min(targetWidth/Math.max(size.x,.01),targetDepth/Math.max(size.z,.01),1.55); model.scale.setScalar(fit);
      model.position.set(-center.x*fit,-bounds.min.y*fit,-center.z*fit); anchor.add(model);
    });
  }
  private addTV(room: Room, floorY: number): void {
    const standX=room.x+room.w*.52, z=room.z+.19;
    this.addProxyBox(standX,floorY+.32,z,.95,.5,.28,'#9b7757');
    const screen=new THREE.Mesh(new THREE.BoxGeometry(1.28,.77,.075),new THREE.MeshPhysicalMaterial({color:'#17211e',roughness:.16,metalness:.22,clearcoat:.8}));
    screen.position.set(standX,floorY+1.08,z+.12);screen.castShadow=true;this.house.add(screen);
    const panel=new THREE.Mesh(new THREE.PlaneGeometry(1.18,.67),new THREE.MeshBasicMaterial({color:'#243c37'}));panel.position.set(standX,floorY+1.08,z+.162);this.house.add(panel);
  }
  private makeLabel(text: string): THREE.Sprite { const c=document.createElement('canvas'); c.width=256;c.height=64; const ctx=c.getContext('2d')!; ctx.fillStyle='rgba(255,255,255,.86)';ctx.beginPath();ctx.roundRect(4,4,248,56,20);ctx.fill();ctx.fillStyle='#67736b';ctx.font='600 23px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,128,33);const texture=new THREE.CanvasTexture(c);const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));sprite.scale.set(2.1,.52,1);sprite.renderOrder=8;return sprite; }
  private createRouter(): void {
    if(this.routerObject) this.house.remove(this.routerObject); this.routerObject=new THREE.Group();
    const body=new THREE.Mesh(new THREE.BoxGeometry(.66,.16,.46),new THREE.MeshStandardMaterial({color:'#263b32',roughness:.45})); body.castShadow=true; body.position.y=.25; this.routerObject.add(body);
    for (let i=0;i<3;i++){const antenna=new THREE.Mesh(new THREE.CylinderGeometry(.018,.024,.48,8),new THREE.MeshStandardMaterial({color:'#263b32'}));antenna.position.set(-.22+i*.22,.55,-.06);antenna.rotation.z=-.12;this.routerObject.add(antenna);}
    const glow=new THREE.Mesh(new THREE.SphereGeometry(.07,16,12),new THREE.MeshBasicMaterial({color:'#44d59a'}));glow.position.set(.2,.36,.18);this.routerObject.add(glow);
    const ring=new THREE.Mesh(new THREE.TorusGeometry(.54,.025,8,48),new THREE.MeshBasicMaterial({color:'#50d8a2'}));ring.rotation.x=Math.PI/2;ring.position.y=.2;this.routerObject.add(ring);
    const badge=this.makeLabel('✦  SWEET SPOT'); badge.position.set(0, 1.32, 0); badge.scale.set(1.9, .46, 1); badge.visible=false; badge.userData['isSweetSpotBadge']=true; this.routerObject.add(badge);
    this.routerObject.userData['isRouter']=true;this.house.add(this.routerObject);
  }
  private updateRouterPosition(): void {
    if(this.routerObject){
      this.routerObject.position.set(this.router.x,this.router.floor*3.5,this.router.z);
      this.routerObject.position.y += .08;
      this.routerObject.traverse(o=>{
        if(o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial && o.geometry instanceof THREE.TorusGeometry) o.material.color.set(this.bestResult?'#39c98a':'#77baed');
        if(o.userData['isSweetSpotBadge']) o.visible = this.bestResult;
      });
    }
  }
  private buildMarkers(): void {
    if(!this.markers)return; this.clearGroup(this.markers);
    for(const spot of this.activities){const val=this.calcSignal(spot.x,spot.z,spot.floor);const color=this.signalColor(val);const base=new THREE.Mesh(new THREE.CylinderGeometry(.32,.32,.035,28),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.82}));base.position.set(spot.x,spot.floor*3.5+.2,spot.z);this.markers.add(base);const ring=new THREE.Mesh(new THREE.TorusGeometry(.37,.025,6,32),new THREE.MeshBasicMaterial({color:'#ffffff'}));ring.rotation.x=Math.PI/2;ring.position.copy(base.position);ring.position.y+=.035;this.markers.add(ring);const sprite=this.makeLabel(`${spot.icon}  ${spot.name}`);sprite.position.set(spot.x,spot.floor*3.5+1.1,spot.z);sprite.scale.set(1.75,.44,1);this.markers.add(sprite);}
  }
  updateSignal(): void {
    if(!this.signalLayer)return;
    if(!this.showCoverage){this.clearGroup(this.signalLayer);this.buildMarkers();return;}
    this.clearGroup(this.signalLayer); const tile=.36, half=(tile-.025)/2;
    const positions:number[]=[]; const colors:number[]=[];
    for(const room of this.layout.rooms){const y=room.floor*3.5+.105;for(let x=room.x+.14;x<room.x+room.w-.14;x+=tile)for(let z=room.z+.14;z<room.z+room.d-.14;z+=tile){
      const dbm=this.calcSignal(x,z,room.floor), color=new THREE.Color(this.signalColor(dbm)), alpha=dbm<-76?.25:.48;
      positions.push(x-half,y,z-half, x+half,y,z-half, x+half,y,z+half, x-half,y,z+half);
      for(let i=0;i<4;i++) colors.push(color.r,color.g,color.b,alpha);
    }}
    if(positions.length){const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,4));const indices:number[]=[];for(let i=0;i<positions.length/3;i+=4)indices.push(i,i+2,i+1,i,i+3,i+2);geometry.setIndex(indices);const surface=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,side:THREE.DoubleSide}));surface.renderOrder=2;this.signalLayer.add(surface);}
    this.buildMarkers();
  }
  private onPointerDown = (event: PointerEvent): void => {
    this.updatePointer(event); this.raycaster.setFromCamera(this.pointer,this.camera); const hits=this.raycaster.intersectObject(this.routerObject,true);
    if(hits.length){this.draggingRouter=true;this.controls.enabled=false;this.renderer.domElement.setPointerCapture(event.pointerId);return;}
    if(this.addSpotMode){const point=this.intersectFloor(event);if(point){const room=this.layout.rooms.find(r=>r.floor===this.currentFloor&&point.x>=r.x&&point.x<=r.x+r.w&&point.z>=r.z&&point.z<=r.z+r.d);if(room){this.activities=[...this.activities,{id:Date.now(),name:'New spot',icon:'✦',x:point.x,z:point.z,floor:this.currentFloor}];this.addSpotMode=false;this.buildMarkers();this.calculateScores();this.setToast('New signal spot added');}}}
  };
  private onPointerMove = (event: PointerEvent): void => {if(!this.draggingRouter)return;const point=this.intersectFloor(event);if(point){const room=this.layout.rooms.find(r=>r.floor===this.currentFloor&&point.x>=r.x&&point.x<=r.x+r.w&&point.z>=r.z&&point.z<=r.z+r.d);if(room)this.moveRouter(point.x,point.z,this.currentFloor);}};
  private onPointerUp = (): void => {if(this.draggingRouter){this.draggingRouter=false;this.controls.enabled=true;}};
  private updatePointer(event: PointerEvent): void {const rect=this.renderer.domElement.getBoundingClientRect();this.pointer.x=((event.clientX-rect.left)/rect.width)*2-1;this.pointer.y=-((event.clientY-rect.top)/rect.height)*2+1;}
  private intersectFloor(event: PointerEvent): THREE.Vector3 | null {this.updatePointer(event);this.raycaster.setFromCamera(this.pointer,this.camera);const y=this.currentFloor*3.5+.2;this.floorPlane.constant=-y;const point=new THREE.Vector3();return this.raycaster.ray.intersectPlane(this.floorPlane,point)?point:null;}
  roomForSpot(item: ActivitySpot): string { return this.layout.rooms.find(r => r.floor === item.floor && item.x >= r.x && item.x <= r.x+r.w && item.z >= r.z && item.z <= r.z+r.d)?.name ?? 'Home'; }
  trackSpot(_:number,item:ActivitySpot):string{return `${item.name}-${item.id}`;}
}
