/**
 * Block Blast — полноценная реализация на чистом JavaScript
 */

const BOARD_SIZE = 8;
const STORAGE_KEY_BEST = 'block_blast_best_score_v1';

const COLORS = [
    'color-red',
    'color-orange',
    'color-yellow',
    'color-green',
    'color-lime',
    'color-cyan',
    'color-blue',
    'color-purple'
];

// Набор классических фигур Block Blast
const SHAPES = [
    // Одиночный блок
    [[1]],

    // Домино (2 блока)
    [[1, 1]],
    [[1], [1]],

    // Тримино (3 блока)
    [[1, 1, 1]],
    [[1], [1], [1]],
    [[1, 1], [1, 0]],
    [[1, 1], [0, 1]],
    [[1, 0], [1, 1]],
    [[0, 1], [1, 1]],

    // Тетрамино (4 блока)
    [[1, 1, 1, 1]],
    [[1], [1], [1], [1]],
    [[1, 1], [1, 1]], // Квадрат 2x2
    [[1, 1, 1], [0, 1, 0]], // T
    [[0, 1, 0], [1, 1, 1]],
    [[1, 0], [1, 1], [1, 0]],
    [[0, 1], [1, 1], [0, 1]],
    [[1, 0], [1, 0], [1, 1]], // L
    [[0, 1], [0, 1], [1, 1]],
    [[1, 1], [1, 0], [1, 0]],
    [[1, 1], [0, 1], [0, 1]],
    [[1, 1, 1], [1, 0, 0]],
    [[1, 1, 1], [0, 0, 1]],
    [[1, 0, 0], [1, 1, 1]],
    [[0, 0, 1], [1, 1, 1]],
    [[1, 1, 0], [0, 1, 1]], // Z / S
    [[0, 1, 1], [1, 1, 0]],
    [[1, 0], [1, 1], [0, 1]],
    [[0, 1], [1, 1], [1, 0]],

    // Пентамино и крупные блоки (5–9 блоков)
    [[1, 1, 1, 1, 1]], // Линия 5
    [[1], [1], [1], [1], [1]],
    [[1, 1, 1], [1, 1, 1]], // Прямоугольник 2x3
    [[1, 1], [1, 1], [1, 1]], // Прямоугольник 3x2
    [[1, 1, 1], [1, 1, 1], [1, 1, 1]], // Большой квадрат 3x3
    [[1, 0, 0], [1, 0, 0], [1, 1, 1]], // Большой угол 3x3
    [[0, 0, 1], [0, 0, 1], [1, 1, 1]],
    [[1, 1, 1], [1, 0, 0], [1, 0, 0]],
    [[1, 1, 1], [0, 0, 1], [0, 0, 1]]
];

/* --- Звуковой синтезатор (Web Audio API, без внешних файлов) --- */
class SoundFX {
    constructor() {
        this.enabled = true;
        this.ctx = null;
    }

    init() {
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) {
                this.ctx = new AudioCtx();
            }
        }
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
    }

    toggle() {
        this.enabled = !this.enabled;
        return this.enabled;
    }

    playTone(freq, type, duration, gainVal = 0.14, delay = 0) {
        if (!this.enabled) return;
        this.init();
        if (!this.ctx) return;

        const now = this.ctx.currentTime + delay;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);

        gain.gain.setValueAtTime(gainVal, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + duration);
    }

    pickup() {
        this.playTone(340, 'sine', 0.08, 0.1);
    }

    place() {
        this.playTone(220, 'triangle', 0.1, 0.16);
        this.playTone(330, 'sine', 0.09, 0.1, 0.03);
    }

    clear(linesCount, comboCount) {
        const baseNotes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        const pitchBoost = Math.min(comboCount * 40, 240);
        const count = Math.min(linesCount + 2, baseNotes.length);

        for (let i = 0; i < count; i++) {
            this.playTone(baseNotes[i] + pitchBoost, 'triangle', 0.25, 0.16, i * 0.055);
        }
    }

    gameOver() {
        const notes = [392, 349.23, 311.13, 261.63];
        notes.forEach((n, idx) => {
            this.playTone(n, 'sawtooth', 0.28, 0.1, idx * 0.14);
        });
    }
}

/* --- Основной класс игры --- */
class BlockBlastGame {
    constructor() {
        // Состояние игры
        this.grid = this.createEmptyGrid();
        this.dockPieces = [null, null, null];
        this.score = 0;
        this.bestScore = this.loadBestScore();
        this.streak = 0; // Серия ходов подряд с очисткой линий
        this.isBusy = false; // Блокировка ввода на время анимации
        this.isGameOver = false;

        // Состояние перетаскивания
        this.dragState = null;

        // DOM-элементы
        this.boardEl = document.getElementById('board');
        this.fxLayerEl = document.getElementById('fx-layer');
        this.currentScoreEl = document.getElementById('current-score');
        this.bestScoreEl = document.getElementById('best-score');
        this.comboBadgeEl = document.getElementById('combo-badge');
        this.slotEls = Array.from(document.querySelectorAll('.slot'));
        this.modalEl = document.getElementById('game-over-modal');
        this.finalScoreEl = document.getElementById('final-score');
        this.finalBestEl = document.getElementById('final-best');
        this.newRecordBannerEl = document.getElementById('new-record-banner');
        this.soundBtn = document.getElementById('sound-btn');
        this.restartBtn = document.getElementById('restart-btn');
        this.playAgainBtn = document.getElementById('play-again-btn');

        this.sfx = new SoundFX();
        this.cellElements = [];

        this.initBoardDOM();
        this.bindEvents();
        this.startNewGame();
    }

    createEmptyGrid() {
        return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(null));
    }

    loadBestScore() {
        try {
            return parseInt(localStorage.getItem(STORAGE_KEY_BEST), 10) || 0;
        } catch {
            return 0;
        }
    }

    saveBestScore(val) {
        try {
            localStorage.setItem(STORAGE_KEY_BEST, String(val));
        } catch {
            // Игнорируем ошибку, если localStorage недоступен
        }
    }

    initBoardDOM() {
        this.boardEl.innerHTML = '';
        this.cellElements = [];

        for (let r = 0; r < BOARD_SIZE; r++) {
            const rowEls = [];
            for (let c = 0; c < BOARD_SIZE; c++) {
                const cell = document.createElement('div');
                cell.className = 'cell';
                cell.dataset.row = r;
                cell.dataset.col = c;
                this.boardEl.appendChild(cell);
                rowEls.push(cell);
            }
            this.cellElements.push(rowEls);
        }
    }

    bindEvents() {
        this.restartBtn.addEventListener('click', () => {
            this.sfx.pickup();
            this.startNewGame();
        });

        this.playAgainBtn.addEventListener('click', () => {
            this.sfx.pickup();
            this.startNewGame();
        });

        this.soundBtn.addEventListener('click', () => {
            const isOn = this.sfx.toggle();
            this.soundBtn.textContent = isOn ? '🔊' : '🔇';
            if (isOn) this.sfx.pickup();
        });

        // События перетаскивания для слотов
        this.slotEls.forEach((slotEl, index) => {
            slotEl.addEventListener('pointerdown', (e) => this.handlePointerDown(e, index));
        });

        window.addEventListener('pointermove', (e) => this.handlePointerMove(e));
        window.addEventListener('pointerup', (e) => this.handlePointerUp(e));
        window.addEventListener('pointercancel', (e) => this.handlePointerUp(e));
    }

    startNewGame() {
        this.grid = this.createEmptyGrid();
        this.score = 0;
        this.streak = 0;
        this.isBusy = false;
        this.isGameOver = false;
        this.cancelDrag();

        this.modalEl.classList.add('hidden');
        this.updateScoreUI(false);
        this.updateComboBadge();
        this.renderBoard();
        this.spawnNewDockPieces();
    }

    /* --- Генерация фигур --- */
    generateRandomPiece() {
        const shape = SHAPES[Math.floor(Math.random() * SHAPES.length)];
        const color = COLORS[Math.floor(Math.random() * COLORS.length)];
        return {
            matrix: shape,
            color: color,
            rows: shape.length,
            cols: shape[0].length
        };
    }

    spawnNewDockPieces() {
        for (let i = 0; i < 3; i++) {
            this.dockPieces[i] = this.generateRandomPiece();
        }
        this.renderDock();
        this.checkGameOverState();
    }

    renderDock() {
        this.slotEls.forEach((slotEl, index) => {
            slotEl.innerHTML = '';
            const piece = this.dockPieces[index];

            if (!piece) {
                slotEl.classList.add('empty');
                slotEl.classList.remove('unplayable');
                return;
            }

            slotEl.classList.remove('empty');

            const preview = document.createElement('div');
            preview.className = 'piece-preview';

            // Масштабируем размер мини-блоков в доке в зависимости от габаритов фигуры
            const maxDim = Math.max(piece.rows, piece.cols);
            const tileSize = maxDim >= 5 ? 16 : maxDim === 4 ? 19 : 23;

            preview.style.gridTemplateColumns = `repeat(${piece.cols}, ${tileSize}px)`;
            preview.style.gridTemplateRows = `repeat(${piece.rows}, ${tileSize}px)`;

            for (let r = 0; r < piece.rows; r++) {
                for (let c = 0; c < piece.cols; c++) {
                    const tile = document.createElement('div');
                    if (piece.matrix[r][c]) {
                        tile.className = `block-tile ${piece.color}`;
                    }
                    preview.appendChild(tile);
                }
            }

            slotEl.appendChild(preview);
        });

        this.updatePlayableHints();
    }

    updatePlayableHints() {
        this.slotEls.forEach((slotEl, index) => {
            const piece = this.dockPieces[index];
            if (!piece) return;

            if (this.canPlacePieceAnywhere(piece)) {
                slotEl.classList.remove('unplayable');
            } else {
                slotEl.classList.add('unplayable');
            }
        });
    }

    /* --- Отрисовка игрового поля --- */
    renderBoard() {
        for (let r = 0; r < BOARD_SIZE; r++) {
            for (let c = 0; c < BOARD_SIZE; c++) {
                const cell = this.cellElements[r][c];
                const color = this.grid[r][c];

                cell.className = 'cell';
                if (color) {
                    cell.classList.add('block-tile', color);
                }
            }
        }
    }

    /* --- Логика перетаскивания (Drag & Drop) --- */
    handlePointerDown(e, slotIndex) {
        if (this.isBusy || this.isGameOver || this.dragState) return;

        const piece = this.dockPieces[slotIndex];
        if (!piece) return;

        e.preventDefault();
        this.sfx.init();
        this.sfx.pickup();

        const sampleCell = this.cellElements[0][0].getBoundingClientRect();
        const cellSize = sampleCell.width;
        const gap = 4;

        // Создаём перетаскиваемый элемент в натуральную величину клеток поля
        const dragEl = document.createElement('div');
        dragEl.className = 'drag-piece';
        dragEl.style.gridTemplateColumns = `repeat(${piece.cols}, ${cellSize}px)`;
        dragEl.style.gridTemplateRows = `repeat(${piece.rows}, ${cellSize}px)`;

        for (let r = 0; r < piece.rows; r++) {
            for (let c = 0; c < piece.cols; c++) {
                const tile = document.createElement('div');
                if (piece.matrix[r][c]) {
                    tile.className = `block-tile ${piece.color}`;
                }
                dragEl.appendChild(tile);
            }
        }

        document.body.appendChild(dragEl);

        const sourcePreview = this.slotEls[slotIndex].querySelector('.piece-preview');
        if (sourcePreview) {
            sourcePreview.classList.add('dragging-source');
        }

        const totalWidth = piece.cols * cellSize + (piece.cols - 1) * gap;
        const totalHeight = piece.rows * cellSize + (piece.rows - 1) * gap;

        // На сенсорных экранах приподнимаем фигуру над пальцем для лучшего обзора
        const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
        const touchOffsetY = isTouch ? Math.max(65, totalHeight * 0.65) : 15;

        this.dragState = {
            slotIndex,
            piece,
            dragEl,
            sourcePreview,
            cellSize,
            gap,
            totalWidth,
            totalHeight,
            touchOffsetY,
            targetRow: null,
            targetCol: null
        };

        this.updateDragPosition(e.clientX, e.clientY);
    }

    handlePointerMove(e) {
        if (!this.dragState) return;
        e.preventDefault();
        this.updateDragPosition(e.clientX, e.clientY);
    }

    updateDragPosition(clientX, clientY) {
        const state = this.dragState;
        const left = clientX - state.totalWidth / 2;
        const top = clientY - state.totalHeight / 2 - state.touchOffsetY;

        state.dragEl.style.transform = `translate3d(${left}px, ${top}px, 0)`;

        // Вычисляем координаты левого верхнего угла фигуры относительно сетки поля
        const boardRect = this.boardEl.getBoundingClientRect();
        const step = state.cellSize + state.gap;

        const relX = left - boardRect.left;
        const relY = top - boardRect.top;

        const col = Math.round(relX / step);
        const row = Math.round(relY / step);

        this.clearPreviewHighlights();

        if (this.canPlacePiece(state.piece, row, col)) {
            state.targetRow = row;
            state.targetCol = col;
            this.showPlacementPreview(state.piece, row, col);
        } else {
            state.targetRow = null;
            state.targetCol = null;
        }
    }

    handlePointerUp(e) {
        if (!this.dragState) return;

        const state = this.dragState;
        this.clearPreviewHighlights();

        if (state.targetRow !== null && state.targetCol !== null) {
            const { slotIndex, piece, targetRow, targetCol } = state;
            this.cleanupDragDOM();
            this.placePieceOnBoard(slotIndex, piece, targetRow, targetCol);
        } else {
            this.cancelDrag();
        }
    }

    cleanupDragDOM() {
        if (!this.dragState) return;
        if (this.dragState.dragEl && this.dragState.dragEl.parentNode) {
            this.dragState.dragEl.parentNode.removeChild(this.dragState.dragEl);
        }
        if (this.dragState.sourcePreview) {
            this.dragState.sourcePreview.classList.remove('dragging-source');
        }
        this.dragState = null;
    }

    cancelDrag() {
        this.clearPreviewHighlights();
        this.cleanupDragDOM();
    }

    /* --- Проверка валидности размещения --- */
    canPlacePiece(piece, startRow, startCol) {
        for (let r = 0; r < piece.rows; r++) {
            for (let c = 0; c < piece.cols; c++) {
                if (!piece.matrix[r][c]) continue;

                const boardR = startRow + r;
                const boardC = startCol + c;

                if (
                    boardR < 0 ||
                    boardR >= BOARD_SIZE ||
                    boardC < 0 ||
                    boardC >= BOARD_SIZE
                ) {
                    return false;
                }

                if (this.grid[boardR][boardC] !== null) {
                    return false;
                }
            }
        }
        return true;
    }

    canPlacePieceAnywhere(piece) {
        for (let r = 0; r < BOARD_SIZE; r++) {
            for (let c = 0; c < BOARD_SIZE; c++) {
                if (this.canPlacePiece(piece, r, c)) {
                    return true;
                }
            }
        }
        return false;
    }

    /* --- Подсветка предпросмотра и потенциально очищаемых линий --- */
    clearPreviewHighlights() {
        for (let r = 0; r < BOARD_SIZE; r++) {
            for (let c = 0; c < BOARD_SIZE; c++) {
                const cell = this.cellElements[r][c];
                cell.classList.remove('ghost', 'will-clear');
                if (!this.grid[r][c]) {
                    cell.className = 'cell';
                }
            }
        }
    }

    showPlacementPreview(piece, startRow, startCol) {
        // Симулируем установку, чтобы узнать, какие линии закроются
        const tempOccupied = new Set();
        for (let r = 0; r < piece.rows; r++) {
            for (let c = 0; c < piece.cols; c++) {
                if (piece.matrix[r][c]) {
                    const br = startRow + r;
                    const bc = startCol + c;
                    tempOccupied.add(`${br},${bc}`);
                    const cell = this.cellElements[br][bc];
                    cell.classList.add('block-tile', piece.color, 'ghost');
                }
            }
        }

        // Проверяем строки и столбцы, которые полностью заполнятся
        const rowsToClear = [];
        const colsToClear = [];

        for (let r = 0; r < BOARD_SIZE; r++) {
            let full = true;
            for (let c = 0; c < BOARD_SIZE; c++) {
                if (this.grid[r][c] === null && !tempOccupied.has(`${r},${c}`)) {
                    full = false;
                    break;
                }
            }
            if (full) rowsToClear.push(r);
        }

        for (let c = 0; c < BOARD_SIZE; c++) {
            let full = true;
            for (let r = 0; r < BOARD_SIZE; r++) {
                if (this.grid[r][c] === null && !tempOccupied.has(`${r},${c}`)) {
                    full = false;
                    break;
                }
            }
            if (full) colsToClear.push(c);
        }

        rowsToClear.forEach((r) => {
            for (let c = 0; c < BOARD_SIZE; c++) {
                this.cellElements[r][c].classList.add('will-clear');
            }
        });

        colsToClear.forEach((c) => {
            for (let r = 0; r < BOARD_SIZE; r++) {
                this.cellElements[r][c].classList.add('will-clear');
            }
        });
    }

    /* --- Установка фигуры на поле и обработка линий --- */
    async placePieceOnBoard(slotIndex, piece, startRow, startCol) {
        this.isBusy = true;
        this.sfx.place();

        let placedBlocksCount = 0;
        const placedCoords = [];

        for (let r = 0; r < piece.rows; r++) {
            for (let c = 0; c < piece.cols; c++) {
                if (piece.matrix[r][c]) {
                    const br = startRow + r;
                    const bc = startCol + c;
                    this.grid[br][bc] = piece.color;
                    placedBlocksCount++;
                    placedCoords.push({ r: br, c: bc });
                }
            }
        }

        // Убираем фигуру из дока
        this.dockPieces[slotIndex] = null;
        this.renderBoard();
        this.renderDock();

        // Анимация установки новых блоков
        placedCoords.forEach(({ r, c }) => {
            this.cellElements[r][c].classList.add('pop-in');
        });

        // Начисляем базовые очки за каждый поставленный блок
        this.addScore(placedBlocksCount * 10);

        // Ищем заполненные строки и столбцы
        const fullRows = [];
        const fullCols = [];

        for (let r = 0; r < BOARD_SIZE; r++) {
            if (this.grid[r].every((cell) => cell !== null)) {
                fullRows.push(r);
            }
        }

        for (let c = 0; c < BOARD_SIZE; c++) {
            let full = true;
            for (let r = 0; r < BOARD_SIZE; r++) {
                if (this.grid[r][c] === null) {
                    full = false;
                    break;
                }
            }
            if (full) fullCols.push(c);
        }

        const totalLinesCleared = fullRows.length + fullCols.length;

        if (totalLinesCleared > 0) {
            this.streak++;
            await this.clearLinesWithAnimation(fullRows, fullCols, placedCoords[0]);
        } else {
            this.streak = 0;
            this.updateComboBadge();
        }

        // Если все 3 фигуры в доке использованы — выдаём новую тройку
        if (this.dockPieces.every((p) => p === null)) {
            this.spawnNewDockPieces();
        } else {
            this.updatePlayableHints();
            this.checkGameOverState();
        }

        this.isBusy = false;
    }

    async clearLinesWithAnimation(rows, cols, anchorCoord) {
        const totalLines = rows.length + cols.length;
        this.sfx.clear(totalLines, this.streak);

        const cellsToClear = new Set();
        rows.forEach((r) => {
            for (let c = 0; c < BOARD_SIZE; c++) cellsToClear.add(`${r},${c}`);
        });
        cols.forEach((c) => {
            for (let r = 0; r < BOARD_SIZE; r++) cellsToClear.add(`${r},${c}`);
        });

        // Запускаем анимацию вспышки и разлетающихся частиц
        cellsToClear.forEach((key) => {
            const [r, c] = key.split(',').map(Number);
            const cellEl = this.cellElements[r][c];
            const colorClass = this.grid[r][c];
            cellEl.classList.add('clearing');
            this.spawnCellParticles(cellEl, colorClass);
        });

        // Расчёт очков с учётом комбо и серии
        const baseLinePoints = totalLines * 100;
        const multiLineBonus = totalLines > 1 ? (totalLines - 1) * 150 : 0;
        const streakMultiplier = this.streak > 1 ? 1 + (this.streak - 1) * 0.5 : 1;
        const earnedPoints = Math.round((baseLinePoints + multiLineBonus) * streakMultiplier);

        this.addScore(earnedPoints);
        this.updateComboBadge();

        // Всплывающий текст с очками и комбо
        const anchorCell = this.cellElements[anchorCoord.r][anchorCoord.c];
        this.showFloatingScore(anchorCell, `+${earnedPoints}`, totalLines, this.streak);

        await new Promise((resolve) => setTimeout(resolve, 330));

        // Очищаем данные сетки
        cellsToClear.forEach((key) => {
            const [r, c] = key.split(',').map(Number);
            this.grid[r][c] = null;
        });

        // Бонус за полную очистку всего игрового поля (All Clear)
        const isBoardEmpty = this.grid.every((row) => row.every((cell) => cell === null));
        if (isBoardEmpty) {
            this.addScore(1000);
            const centerCell = this.cellElements[3][3];
            this.showFloatingScore(centerCell, 'ПОЛЕ ОЧИЩЕНО! +1000', 3, this.streak);
        }

        this.renderBoard();
    }

    /* --- Визуальные эффекты --- */
    spawnCellParticles(cellEl, colorClass) {
        const boardRect = this.boardEl.getBoundingClientRect();
        const cellRect = cellEl.getBoundingClientRect();
        const centerX = cellRect.left - boardRect.left + cellRect.width / 2;
        const centerY = cellRect.top - boardRect.top + cellRect.height / 2;

        for (let i = 0; i < 4; i++) {
            const particle = document.createElement('div');
            particle.className = `particle ${colorClass || 'color-cyan'}`;
            particle.style.left = `${centerX}px`;
            particle.style.top = `${centerY}px`;

            const angle = (Math.PI / 2) * i + (Math.random() - 0.5);
            const dist = 24 + Math.random() * 28;
            particle.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
            particle.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);

            this.fxLayerEl.appendChild(particle);
            setTimeout(() => particle.remove(), 560);
        }
    }

    showFloatingScore(cellEl, text, linesCount, streak) {
        const boardRect = this.boardEl.getBoundingClientRect();
        const cellRect = cellEl.getBoundingClientRect();

        // Ограничиваем координаты, чтобы текст не обрезался за краями поля
        const rawX = cellRect.left - boardRect.left + cellRect.width / 2;
        const rawY = cellRect.top - boardRect.top + cellRect.height / 2;
        const clampedX = Math.max(75, Math.min(boardRect.width - 75, rawX));
        const clampedY = Math.max(40, Math.min(boardRect.height - 40, rawY));

        const label = document.createElement('div');
        label.className = 'floating-text';
        if (linesCount > 1 || streak > 1) {
            label.classList.add('combo-text');
        }

        let prefix = '';
        if (linesCount >= 3) prefix = 'СУПЕР! ';
        else if (linesCount === 2) prefix = 'ДВОЙНОЙ! ';
        else if (streak >= 2) prefix = `СЕРИЯ x${streak}! `;

        label.textContent = `${prefix}${text}`;
        label.style.left = `${clampedX}px`;
        label.style.top = `${clampedY}px`;

        this.fxLayerEl.appendChild(label);
        setTimeout(() => label.remove(), 960);
    }

    /* --- Очки, рекорды и проверка Game Over --- */
    addScore(points) {
        this.score += points;
        const isNewBest = this.score > this.bestScore;
        if (isNewBest) {
            this.bestScore = this.score;
            this.saveBestScore(this.bestScore);
        }
        this.updateScoreUI(true);
    }

    updateScoreUI(animate) {
        this.currentScoreEl.textContent = this.score;
        this.bestScoreEl.textContent = this.bestScore;

        if (animate) {
            this.currentScoreEl.classList.remove('bump');
            void this.currentScoreEl.offsetWidth; // Перезапуск CSS-анимации
            this.currentScoreEl.classList.add('bump');
        }
    }

    updateComboBadge() {
        if (this.streak >= 2) {
            this.comboBadgeEl.textContent = `COMBO x${this.streak}`;
            this.comboBadgeEl.classList.remove('hidden');
        } else {
            this.comboBadgeEl.classList.add('hidden');
        }
    }

    checkGameOverState() {
        const remainingPieces = this.dockPieces.filter((p) => p !== null);
        if (remainingPieces.length === 0) return;

        const hasValidMove = remainingPieces.some((piece) =>
            this.canPlacePieceAnywhere(piece)
        );

        if (!hasValidMove) {
            this.triggerGameOver();
        }
    }

    triggerGameOver() {
        this.isGameOver = true;
        this.sfx.gameOver();

        this.finalScoreEl.textContent = this.score;
        this.finalBestEl.textContent = this.bestScore;

        if (this.score > 0 && this.score >= this.bestScore) {
            this.newRecordBannerEl.classList.remove('hidden');
        } else {
            this.newRecordBannerEl.classList.add('hidden');
        }

        setTimeout(() => {
            this.modalEl.classList.remove('hidden');
        }, 450);
    }
}

// Запуск игры после загрузки DOM
document.addEventListener('DOMContentLoaded', () => {
    new BlockBlastGame();
});