// 侧边栏Tab切换函数
function switchTab(ele) {
    // 取消所有菜单激活状态
    document.querySelectorAll('.sidebar-menu-item').forEach(item => {
        item.classList.remove('active');
    })
    // 当前选中项激活
    ele.classList.add('active');
    // 隐藏所有主内容区域
    document.querySelectorAll('.data-section').forEach(section => {
        section.classList.remove('active');
    })
    // 显示目标选中的内容区域
    document.getElementById(ele.dataset.target).classList.add('active');
}

// 初始化
window.onload = function() {
    checkBluetoothSupport();
    // 页面加载完成后默认激活设备信息页面
    switchTab(document.querySelector('[data-target="bmsInfoSection"]'));
};

// ⭐ 修复设备列表显示（正确MAC地址 + 连接状态）
function updateDeviceList() {
    const deviceList = document.getElementById('deviceList');
    const filterName = document.getElementById('filterName').value.trim().toLowerCase();
    document.getElementById('deviceCount').textContent = devices.length;

    if (devices.length === 0) {
        deviceList.innerHTML = '<p style="color: #718096; text-align: center;">暂无设备，请点击上方按钮扫描</p>';
        return;
    }

    deviceList.innerHTML = devices.map((device, index) => {
        const name = device.name || '未知设备';
        // ⭐ 修复：正确提取MAC地址
        const macAddress = extractMacAddress(device.id);
                
        // 模拟信号强度
        const rssi = -40 - Math.floor(Math.random() * 50);
        const signalLevel = Math.max(1, Math.min(4, Math.floor((rssi + 90) / 20)));
                
        const signalBars = Array.from({length: 4}, (_, i) => 
            `<span class="signal-bar ${i < signalLevel ? 'active' : ''}"></span>`
        ).join('');

        const matchesFilter = !filterName || name.toLowerCase().includes(filterName);
                
        // 判断是否是当前连接的设备
        const isConnected = bluetoothDevice && bluetoothDevice.id === device.id && gattServer && gattServer.connected;

        return `
            <div class="device-item ${isConnected ? 'connected' : ''}" onclick="connectToDevice(${index})" style="${matchesFilter ? '' : 'opacity:0.3;'}">
                <div class="device-name">
                    ${name} 
                    ${isConnected ? '<span style="color: #48bb78; font-size: 12px;">✅ 已连接</span>' : ''}
                </div>
                <div class="device-info">
                    <span>MAC: <strong>${macAddress}</strong></span>
                    <span class="signal-strength">
                        ${signalBars} ${rssi} dBm
                    </span>
                    <button class="btn-success connect-btn" onclick="event.stopPropagation(); connectToDevice(${index})">
                        ${isConnected ? '重连' : '连接'}
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

// ⭐ 修复：连接到过滤设备
async function connectToDevice(index) {
    try {
        bluetoothDevice = devices[index];
        log(`正在连接: ${bluetoothDevice.name}...`, 'system');
                
        document.getElementById('statusIndicator').className = 'status-indicator status-scanning';
        document.getElementById('statusText').textContent = '正在连接...';

        bluetoothDevice.addEventListener('gattserverdisconnected', onDisconnected);
                
        await doRealBleConnect(bluetoothDevice);

    } catch (error) {
        log('连接失败: ' + error.message, 'system');
        alert('连接失败: ' + error.message);
    }
}

// 新增：将解析后的电池数据更新到设备信息面板的控件中
function updateBmsInfoUI(parsedData) {
    if (!parsedData) return;

    // 更新顶部基础信息卡片
    document.getElementById('info-soc').textContent = parsedData.soc.toFixed(1) + ' %';
    document.getElementById('info-soh').textContent = parsedData.soh.toFixed(1) + ' %';
    // document.getElementById('info-total-vol').textContent = parsedData.totalVoltage.toFixed(2) + ' V';
    // document.getElementById('info-current').textContent = parsedData.current.toFixed(2) + ' A';
    // 【修改】更新电池总压（带告警状态）
    const totalVolValElem = document.getElementById('info-total-vol-val');
    const totalVolAlarmCode = parsedData.totalVolAlarm || 0x00; // 获取总压告警码
    totalVolValElem.textContent = parsedData.totalVoltage.toFixed(2);
    // 移除旧类名，添加新类名
    totalVolValElem.className = getAlarmStatusClass(totalVolAlarmCode);
    // 可选：给父容器也加个边框提示
    totalVolValElem.parentElement.parentElement.className = `info-card ${getAlarmContainerClass(totalVolAlarmCode)}`;

    // 【修改】更新充放电流（带告警状态）
    const currentValElem = document.getElementById('info-current-val');
    const currentAlarmCode = parsedData.currentAlarm || 0x00; // 获取电流告警码
    currentValElem.textContent = parsedData.current.toFixed(2);
    // 移除旧类名，添加新类名
    currentValElem.className = getAlarmStatusClass(currentAlarmCode);
    // 可选：给父容器也加个边框提示
    currentValElem.parentElement.parentElement.className = `info-card ${getAlarmContainerClass(currentAlarmCode)}`;

    document.getElementById('info-remain-cap').textContent = parsedData.remainingCapacity.toFixed(2) + ' Ah';
    document.getElementById('info-rated-cap').textContent = parsedData.ratedCapacity.toFixed(2) + ' Ah';
    document.getElementById('info-cycle').textContent = parsedData.cycleCount + ' 次';
    // document.getElementById('info-env-temp').textContent = parsedData.envTemp.toFixed(1) + ' ℃';

    // // 【修改】动态渲染所有电芯电压（带告警状态）
    // const cellContainer = document.getElementById('cell-voltage-container');
    // let cellHtml = '';
            
    // // parsedData.cellVoltages 是电压数组
    // // parsedData.cellVoltageAlarms 是对应的告警码数组
    // parsedData.cellVoltages.forEach((vol, index) => {
    //     // 获取对应索引的告警码，如果不存在则默认为0
    //     const alarmCode = parsedData.cellVoltageAlarms[index] || 0x00;
    //     const statusClass = getAlarmStatusClass(alarmCode);
    //     const containerClass = getAlarmContainerClass(alarmCode);
                
    //     // 生成带有告警样式的 HTML
    //     cellHtml += `<div class="cell-item ${containerClass}">
    //         <div class="cell-name">电芯${index + 1}</div>
    //         <div class="cell-val ${statusClass}">${vol.toFixed(3)} V</div>
    //     </div>`;
    // });
    // cellContainer.innerHTML = cellHtml || '<div style="color:#718096; text-align:center; width:100%;">无数据</div>';
    // 【修改】动态渲染所有电芯电压（带均衡/断线状态标签）
    const cellContainer = document.getElementById('cell-voltage-container');
    let cellHtml = '';
            
    // 确保有数据才渲染
    const balanceBytes = parsedData.balanceStatus || [];
    const disconnectBytes = parsedData.disconnectStatus || [];

    parsedData.cellVoltages.forEach((vol, index) => {
        // 1. 获取电压告警状态 (原有逻辑)
        const alarmCode = parsedData.cellVoltageAlarms[index] || 0x00;
        const volStatusClass = getAlarmStatusClass(alarmCode);
        const volContainerClass = getAlarmContainerClass(alarmCode);
                
        // 2. 获取均衡和断线状态 (新增逻辑)
        const { isBalancing, isDisconnected } = getCellStatus(index, balanceBytes, disconnectBytes);
                
        // 3. 构建状态标签 HTML
        let statusBadges = '';
        if (isBalancing) {
            statusBadges += `<span class="status-badge badge-balance">均衡</span>`;
        }
        if (isDisconnected) {
            statusBadges += `<span class="status-badge badge-disconnect">断线</span>`;
        }
                
        // 4. 生成最终卡片 HTML
        // 如果有断线，可以将整个卡片背景变灰或加特殊边框
        const disconnectBorderClass = isDisconnected ? 'warn-high' : volContainerClass; 

        cellHtml += `<div class="cell-item ${disconnectBorderClass}">
            <div class="cell-status-row">
                ${statusBadges}
            </div>
            <div class="cell-name">电芯${index + 1}</div>
            <div class="cell-val ${volStatusClass}">${vol.toFixed(3)} V</div>
        </div>`;
    });
            
    cellContainer.innerHTML = cellHtml || '<div style="color:#718096; text-align:center; width:100%;">无数据</div>';

    // 【修改】动态渲染所有温度信息（带告警状态）
    const tempContainer = document.getElementById('all-temp-container');
    let tempHtml = '';
            
    // 1. 渲染电芯温度
    // parsedData.temperatures 存储了对象 {type: 'cell', index: 1, value: 25.0}
    // parsedData.tempAlarms 存储了对应顺序的告警码
    let tempAlarmIndex = 0; // 用于追踪 tempAlarms 数组的索引
            
    parsedData.temperatures.forEach((tempObj) => {
        if (tempObj.type === 'cell') {
            const alarmCode = parsedData.tempAlarms[tempAlarmIndex] || 0x00;
            const statusClass = getAlarmStatusClass(alarmCode);
            const containerClass = getAlarmContainerClass(alarmCode);
                    
            tempHtml += `<div class="temp-item ${containerClass}">
                <div class="temp-name">电芯温度${tempObj.index}</div>
                <div class="temp-val ${statusClass}">${tempObj.value.toFixed(1)} ℃</div>
            </div>`;
            tempAlarmIndex++;
        }
    });

    // 2. 渲染环境温度
    // 假设 tempAlarms 数组中，电芯温度之后紧接着是环境温度告警
    const envAlarmCode = parsedData.tempAlarms[tempAlarmIndex] || 0x00;
    const envStatusClass = getAlarmStatusClass(envAlarmCode);
    const envContainerClass = getAlarmContainerClass(envAlarmCode);
            
    tempHtml += `<div class="temp-item ${envContainerClass}">
        <div class="temp-name">环境温度</div>
        <div class="temp-val ${envStatusClass}">${parsedData.envTemp.toFixed(1)} ℃</div>
    </div>`;
    tempAlarmIndex++;

    // 3. 渲染功率温度
    const powerAlarmCode = parsedData.tempAlarms[tempAlarmIndex] || 0x00;
    const powerStatusClass = getAlarmStatusClass(powerAlarmCode);
    const powerContainerClass = getAlarmContainerClass(powerAlarmCode);

    tempHtml += `<div class="temp-item ${powerContainerClass}">
        <div class="temp-name">功率温度</div>
        <div class="temp-val ${powerStatusClass}">${parsedData.powerTemp.toFixed(1)} ℃</div>
    </div>`;

    tempContainer.innerHTML = tempHtml || '<div style="color:#718096; text-align:center; width:100%;">无数据</div>';

    // 【新增】更新系统状态和开关状态
    const sysStatusElem = document.getElementById('info-sys-status');
    const switchStatusElem = document.getElementById('info-switch-status');
            
    if (sysStatusElem) {
        sysStatusElem.textContent = parseSystemStatus(parsedData.systemStatus);
    }
            
    if (switchStatusElem) {
        switchStatusElem.textContent = parseSwitchStatus(parsedData.switchStatus);
    }

    // 【新增】解析并展示告警保护
    const alarmListElem = document.getElementById('alarm-events-list');
    if (alarmListElem && parsedData.alarmEvents) {
        const activeAlarms = parseAlarmEvents(parsedData.alarmEvents);
                
        if (activeAlarms.length === 0) {
            alarmListElem.innerHTML = '<span class="no-alarm-text">✅ 无告警</span>';
        } else {
            // 将每个告警包装成标签样式
            alarmListElem.innerHTML = activeAlarms.map(alarm => 
                `<span class="alarm-tag">${alarm}</span>`
            ).join('');
        }
    }
}

// 日志记录
function log(message, type = 'system') {
    const logBox = document.getElementById('logBox');
    const time = new Date().toLocaleTimeString();
    const entry = document.createElement('div');
    entry.className = `log-entry ${type}`;
    entry.textContent = `[${time}] ${message}`;
    logBox.appendChild(entry);
    logBox.scrollTop = logBox.scrollHeight;
}

// 清空日志
function clearLog() {
    document.getElementById('logBox').innerHTML = '<div class="log-entry system">日志已清空</div>';
}

// 监听过滤器变化
document.getElementById('filterName').addEventListener('input', updateDeviceList);
