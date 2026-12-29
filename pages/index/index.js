const GRID_SIZE = 40;
const STORAGE_KEY = 'snake_best_score';
// 整体速度倍率：1 = 原速，2 = 慢一半（每格移动间隔翻倍）
const SPEED_SLOWDOWN = 2;

const DIFFICULTIES = [
    { key: 'easy', label: '悠闲', interval: 210 },
    { key: 'normal', label: '标准', interval: 150 },
    { key: 'hard', label: '挑战', interval: 105 },
];

const HEAD_COLOR = [16, 185, 129];
const TAIL_COLOR = [4, 120, 87];

function clampChannel(value) {
    return Math.max(0, Math.min(255, Math.round(value)));
}

Page({
    data: {
        score: 0,
        best: 0,
        length: 3,
        difficulty: 'normal',
        difficulties: DIFFICULTIES,
        status: 'idle',
        statusText: '等待开始',
        isNewBest: false,
        hint: '拖动圆盘转向，或在棋盘上滑动',
        knobX: 0,
        knobY: 0,
        dragging: false,
    },

    onLoad() {
        let best = 0;
        try {
            best = Number(wx.getStorageSync(STORAGE_KEY)) || 0;
        } catch (error) {
            best = 0;
        }

        this.snake = [];
        this.dir = { x: 1, y: 0 };
        this.dirQueue = [];
        this.food = { x: 14, y: 10 };
        this.acc = 0;
        this.lastTime = 0;
        this.rafId = 0;
        this.baseInterval = 150;
        this.touchStart = null;

        this.setData({ best });
    },

    onReady() {
        this.initCanvas();
        this.measureDial();
    },

    onShow() {
        if (this.data.status === 'running') {
            this.pauseGame();
        }
    },

    onHide() {
        if (this.data.status === 'running') {
            this.pauseGame();
        }
    },

    onUnload() {
        this.stopLoop();
    },

    initCanvas() {
        wx.createSelectorQuery()
            .select('#snakeCanvas')
            .fields({ node: true, size: true })
            .exec((res) => {
                const target = res && res[0];
                if (!target || !target.node) {
                    return;
                }

                const canvas = target.node;
                let pixelRatio = 2;
                try {
                    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
                    pixelRatio = info.pixelRatio || 2;
                } catch (error) {
                    pixelRatio = 2;
                }

                canvas.width = target.width * pixelRatio;
                canvas.height = target.height * pixelRatio;

                const ctx = canvas.getContext('2d');
                ctx.scale(pixelRatio, pixelRatio);

                this.canvas = canvas;
                this.ctx = ctx;
                this.boardSize = target.width;
                this.cell = target.width / GRID_SIZE;

                this.resetState();
                this.startLoop();
            });
    },

    resetState() {
        const mid = Math.floor(GRID_SIZE / 2);
        this.snake = [
            { x: mid + 1, y: mid },
            { x: mid, y: mid },
            { x: mid - 1, y: mid },
        ];
        this.dir = { x: 1, y: 0 };
        this.dirQueue = [];
        this.acc = 0;
        this.lastTime = 0;
        this.food = this.pickFoodCell();

        const selected = DIFFICULTIES.filter((item) => item.key === this.data.difficulty)[0];
        this.baseInterval = selected ? selected.interval : 150;

        this.setData({
            score: 0,
            length: this.snake.length,
            isNewBest: false,
        });
    },

    pickFoodCell() {
        const occupied = {};
        this.snake.forEach((segment) => {
            occupied[segment.x + '-' + segment.y] = true;
        });

        const free = [];
        for (let x = 0; x < GRID_SIZE; x += 1) {
            for (let y = 0; y < GRID_SIZE; y += 1) {
                if (!occupied[x + '-' + y]) {
                    free.push({ x, y });
                }
            }
        }

        if (!free.length) {
            return { x: 0, y: 0 };
        }
        return free[Math.floor(Math.random() * free.length)];
    },

    startLoop() {
        if (!this.canvas || this.rafId) {
            return;
        }
        if (!this.loopHandler) {
            this.loopHandler = (timestamp) => this.loop(timestamp);
        }
        this.rafId = this.canvas.requestAnimationFrame(this.loopHandler);
    },

    stopLoop() {
        if (this.canvas && this.rafId) {
            this.canvas.cancelAnimationFrame(this.rafId);
        }
        this.rafId = 0;
    },

    loop(timestamp) {
        if (!this.canvas) {
            return;
        }
        this.rafId = this.canvas.requestAnimationFrame(this.loopHandler);

        if (this.data.status === 'running') {
            if (!this.lastTime) {
                this.lastTime = timestamp;
            }
            let delta = timestamp - this.lastTime;
            this.lastTime = timestamp;
            if (delta > 240) {
                delta = 240;
            }
            this.acc += delta;

            let guard = 0;
            while (this.acc >= this.interval() && guard < 4) {
                this.acc -= this.interval();
                guard += 1;
                this.step();
                if (this.data.status !== 'running') {
                    this.acc = 0;
                    break;
                }
            }
        } else {
            this.lastTime = timestamp;
        }

        this.draw(timestamp);
    },

    interval() {
        const speedUp = Math.floor(this.data.score / 4) * 7;
        return Math.max(68, this.baseInterval - speedUp) * SPEED_SLOWDOWN;
    },

    step() {
        if (this.dirQueue.length) {
            this.dir = this.dirQueue.shift();
        }

        const head = this.snake[0];
        const next = { x: head.x + this.dir.x, y: head.y + this.dir.y };

        if (next.x < 0 || next.x >= GRID_SIZE || next.y < 0 || next.y >= GRID_SIZE) {
            this.endGame();
            return;
        }

        const willEat = next.x === this.food.x && next.y === this.food.y;
        const bodyLimit = willEat ? this.snake.length : this.snake.length - 1;

        for (let i = 0; i < bodyLimit; i += 1) {
            if (this.snake[i].x === next.x && this.snake[i].y === next.y) {
                this.endGame();
                return;
            }
        }

        this.snake.unshift(next);

        if (willEat) {
            this.food = this.pickFoodCell();
            const score = this.data.score + 1;
            const nextData = {
                score,
                length: this.snake.length,
            };
            if (score > this.data.best) {
                nextData.best = score;
                nextData.isNewBest = true;
                try {
                    wx.setStorageSync(STORAGE_KEY, score);
                } catch (error) {
                    // 本地存储失败不影响游戏进行
                }
            }
            this.setData(nextData);
            this.vibrate('light');
        } else {
            this.snake.pop();
        }
    },

    endGame() {
        this.vibrate('heavy');
        this.setData({ status: 'over', statusText: '游戏结束' });
    },

    vibrate(type) {
        try {
            wx.vibrateShort({ type });
        } catch (error) {
            // 部分设备不支持振动，忽略
        }
    },

    changeDirection(x, y) {
        if (this.data.status === 'idle') {
            return;
        }
        const last = this.dirQueue.length ? this.dirQueue[this.dirQueue.length - 1] : this.dir;
        if (last.x === -x && last.y === -y) {
            return;
        }
        if (last.x === x && last.y === y) {
            return;
        }
        if (this.dirQueue.length >= 2) {
            return;
        }
        this.dirQueue.push({ x, y });
    },

    measureDial() {
        wx.createSelectorQuery()
            .select('#padDial')
            .boundingClientRect((rect) => {
                if (rect && rect.width) {
                    this.dialRect = rect;
                }
            })
            .exec();
    },

    onDialStart(event) {
        const touch = event.touches && event.touches[0];
        if (!touch) {
            return;
        }
        this.dialActive = true;
        this.setData({ dragging: true });
        // 页面可能被滚动过，按下时重新测量圆盘位置，保证方向换算准确
        wx.createSelectorQuery()
            .select('#padDial')
            .boundingClientRect((rect) => {
                if (rect && rect.width) {
                    this.dialRect = rect;
                }
                if (this.dialActive) {
                    this.updateDial(touch.clientX, touch.clientY, true);
                }
            })
            .exec();
    },

    blockScroll() {
        // 棋盘与圆盘上的拖动不应带动页面滚动
    },

    onDialMove(event) {
        const touch = event.touches && event.touches[0];
        if (!touch || !this.dialActive) {
            return;
        }
        this.updateDial(touch.clientX, touch.clientY, false);
    },

    onDialEnd() {
        if (!this.dialActive) {
            return;
        }
        this.dialActive = false;
        this.setData({ dragging: false, knobX: 0, knobY: 0 });
    },

    // 把手指位置换算成圆盘内的摇杆偏移 + 方向
    updateDial(clientX, clientY, isStart) {
        const rect = this.dialRect;
        if (!rect) {
            this.measureDial();
            return;
        }

        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const dx = clientX - centerX;
        const dy = clientY - centerY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const maxTravel = rect.width * 0.3;
        const scale = distance > maxTravel ? maxTravel / distance : 1;

        const knobX = Math.round(dx * scale * 10) / 10;
        const knobY = Math.round(dy * scale * 10) / 10;
        if (Math.abs(knobX - this.data.knobX) >= 1 || Math.abs(knobY - this.data.knobY) >= 1) {
            this.setData({ knobX, knobY });
        }

        if (isStart && distance < rect.width * 0.08) {
            return;
        }

        const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        let x = 0;
        let y = 0;
        if (angle >= -45 && angle < 45) {
            x = 1;
        } else if (angle >= 45 && angle < 135) {
            y = 1;
        } else if (angle >= 135 || angle < -135) {
            x = -1;
        } else {
            y = -1;
        }

        if (this.data.status !== 'running') {
            return;
        }
        this.steerDial(x, y);
    },

    // 圆盘是绝对方向：只保留一个待执行转向，避免快速画圈时积压过期方向
    steerDial(x, y) {
        if (this.dir.x === x && this.dir.y === y) {
            this.dirQueue = [];
            return;
        }
        if (this.dir.x === -x && this.dir.y === -y) {
            // 反向输入直接忽略，保留已排队的合法转向
            return;
        }
        if (this.dirQueue.length === 1 && this.dirQueue[0].x === x && this.dirQueue[0].y === y) {
            return;
        }
        this.dirQueue = [{ x, y }];
    },

    onBoardTouchStart(event) {
        const touch = event.touches && event.touches[0];
        if (!touch) {
            return;
        }
        this.touchStart = { x: touch.clientX, y: touch.clientY };
    },

    onBoardTouchEnd(event) {
        const start = this.touchStart;
        this.touchStart = null;
        const touch = event.changedTouches && event.changedTouches[0];
        if (!start || !touch) {
            return;
        }

        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        const threshold = 24;

        if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) {
            return;
        }

        if (Math.abs(dx) > Math.abs(dy)) {
            this.changeDirection(dx > 0 ? 1 : -1, 0);
        } else {
            this.changeDirection(0, dy > 0 ? 1 : -1);
        }
    },

    selectDifficulty(event) {
        if (this.data.status === 'running') {
            return;
        }
        const key = event.currentTarget.dataset.key;
        const selected = DIFFICULTIES.filter((item) => item.key === key)[0];
        if (!selected) {
            return;
        }
        this.baseInterval = selected.interval;
        this.setData({ difficulty: key });
    },

    startGame() {
        this.resetState();
        this.setData({ status: 'running', statusText: '进行中' });
        this.startLoop();
    },

    restartGame() {
        this.startGame();
    },

    pauseGame() {
        if (this.data.status !== 'running') {
            return;
        }
        this.setData({ status: 'paused', statusText: '已暂停' });
    },

    resumeGame() {
        if (this.data.status !== 'paused') {
            return;
        }
        this.lastTime = 0;
        this.setData({ status: 'running', statusText: '进行中' });
    },

    togglePause() {
        if (this.data.status === 'running') {
            this.pauseGame();
            return;
        }
        if (this.data.status === 'paused') {
            this.resumeGame();
            return;
        }
        this.startGame();
    },

    roundRect(ctx, x, y, width, height, radius) {
        const r = Math.min(radius, width / 2, height / 2);
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + width - r, y);
        ctx.quadraticCurveTo(x + width, y, x + width, y + r);
        ctx.lineTo(x + width, y + height - r);
        ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
        ctx.lineTo(x + r, y + height);
        ctx.quadraticCurveTo(x, y + height, x, y + height - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
    },

    bodyColor(progress) {
        const r = clampChannel(HEAD_COLOR[0] + (TAIL_COLOR[0] - HEAD_COLOR[0]) * progress);
        const g = clampChannel(HEAD_COLOR[1] + (TAIL_COLOR[1] - HEAD_COLOR[1]) * progress);
        const b = clampChannel(HEAD_COLOR[2] + (TAIL_COLOR[2] - HEAD_COLOR[2]) * progress);
        return 'rgb(' + r + ', ' + g + ', ' + b + ')';
    },

    draw(timestamp) {
        const ctx = this.ctx;
        if (!ctx) {
            return;
        }

        const size = this.boardSize;
        const cell = this.cell;
        const gap = Math.max(0.8, cell * 0.08);

        ctx.clearRect(0, 0, size, size);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size, size);

        ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 1; i < GRID_SIZE; i += 1) {
            const pos = Math.round(i * cell) + 0.5;
            ctx.moveTo(pos, 0);
            ctx.lineTo(pos, size);
            ctx.moveTo(0, pos);
            ctx.lineTo(size, pos);
        }
        ctx.stroke();

        const pulse = 0.5 + 0.5 * Math.sin((timestamp || 0) / 300);
        const foodX = this.food.x * cell + cell / 2;
        const foodY = this.food.y * cell + cell / 2;

        ctx.beginPath();
        ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
        ctx.arc(foodX, foodY, cell * (0.56 + pulse * 0.12), 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.fillStyle = '#f43f5e';
        ctx.arc(foodX, foodY, cell * 0.31, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.arc(foodX - cell * 0.1, foodY - cell * 0.1, cell * 0.09, 0, Math.PI * 2);
        ctx.fill();

        for (let i = this.snake.length - 1; i >= 0; i -= 1) {
            const segment = this.snake[i];
            const x = segment.x * cell + gap;
            const y = segment.y * cell + gap;
            const side = cell - gap * 2;
            const progress = this.snake.length > 1 ? i / (this.snake.length - 1) : 0;

            ctx.fillStyle = i === 0 ? '#10b981' : this.bodyColor(progress);
            this.roundRect(ctx, x, y, side, side, side * 0.32);
            ctx.fill();
        }

        const head = this.snake[0];
        if (head && cell >= 10) {
            const centerX = head.x * cell + cell / 2 + this.dir.x * cell * 0.12;
            const centerY = head.y * cell + cell / 2 + this.dir.y * cell * 0.12;
            const offsetX = -this.dir.y * cell * 0.18;
            const offsetY = this.dir.x * cell * 0.18;

            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(centerX + offsetX, centerY + offsetY, cell * 0.11, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(centerX - offsetX, centerY - offsetY, cell * 0.11, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#0f172a';
            ctx.beginPath();
            ctx.arc(centerX + offsetX + this.dir.x * cell * 0.03, centerY + offsetY + this.dir.y * cell * 0.03, cell * 0.055, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(centerX - offsetX + this.dir.x * cell * 0.03, centerY - offsetY + this.dir.y * cell * 0.03, cell * 0.055, 0, Math.PI * 2);
            ctx.fill();
        }

        if (this.data.status !== 'running') {
            ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
            ctx.fillRect(0, 0, size, size);
        }
    },
});
