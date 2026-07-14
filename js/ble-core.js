// BLE相关变量
let bluetoothDevice = null;
let gattServer = null;
let notifyCharacteristic = null;
let writeCharacteristic = null;
let devices = [];

// 定时自动请求相关变量
let autoRequestTimer = null; // 3秒定时请求定时器
let requestTimeoutTimer = null; // 10秒报文超时定时器
let isAutoRequestRunning = false; // 自动请求运行状态标记
const AUTO_REQUEST_FRAME = new Uint8Array([0x7E, 0x10, 0x00, 0x46, 0x61, 0x00, 0x00, 0xFF, 0xDA, 0x0D]); // 固定发送的请求帧

// BLE报文缓存与拼接相关变量
let rxBuffer = new Uint8Array(0); // 用来缓存分段接收的原始字节
const FRAME_HEADER = 0x7E; // 报文起始符
const FRAME_TAIL = 0x0D; // 报文结束符

// 服务和特征UUID
const SERVICE_UUID = '0000ff00-0000-1000-8000-00805f9b34fb';
const NOTIFY_CHARACTERISTIC_UUID = '0000ff01-0000-1000-8000-00805f9b34fb';
const WRITE_CHARACTERISTIC_UUID = '0000ff02-0000-1000-8000-00805f9b34fb';

// 检查蓝牙支持
function checkBluetoothSupport() {
    const supportMsg = document.getElementById('supportMessage');
            
    if (!navigator.bluetooth) {
    supportMsg.innerHTML = '<div class="no-support">❌ 您的浏览器不支持 Web Bluetooth API。请使用 Chrome 56+、Edge 79+ 或 Opera 43+ 浏览器</div>';
    return;
    }

    supportMsg.innerHTML = '✅ 您的浏览器支持 Web Bluetooth API。请确保使用 HTTPS 或 localhost 访问';
}

// MAC地址提取函数
function extractMacAddress(deviceId) {
    // device.id 格式: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
    // 提取后12位并格式化为 AA:BB:CC:DD:EE:FF
    const match = deviceId.match(/[0-9a-f]{12}$/i);
    if (match) {
    const mac = match;
    return mac.match(/.{2}/g).join(':').toUpperCase();
    }
    return deviceId.substring(0, 17).toUpperCase();
}

// 方法1：普通扫描（接受所有设备）
async function scanDevices() {
    try {
        log('开始扫描设备...', 'system');
                
        document.getElementById('statusIndicator').className = 'status-indicator status-scanning';
        document.getElementById('statusText').textContent = '正在扫描...';

        bluetoothDevice = await navigator.bluetooth.requestDevice({
            acceptAllDevices: true,
            optionalServices: [SERVICE_UUID]
        });

        log(`找到设备: ${bluetoothDevice.name || '未知设备'}`, 'system');

        const filterName = document.getElementById('filterName').value.trim().toLowerCase();
        if (filterName && bluetoothDevice.name && !bluetoothDevice.name.toLowerCase().includes(filterName)) {
            log(`⚠️ 设备名称不匹配过滤器，已跳过`, 'system');
            return;
        }

        addDevice(bluetoothDevice);
                
        bluetoothDevice.addEventListener('gattserverdisconnected', onDisconnected);
        await doRealBleConnect(bluetoothDevice);

    } catch (error) {
        if (error.name !== 'NotFoundError') {
            log('扫描失败: ' + error.message, 'system');
        }
        document.getElementById('statusIndicator').className = 'status-indicator status-disconnected';
        document.getElementById('statusText').textContent = '已取消';
    }
}

// 方法2：只扫描有目标服务的设备（推荐）
async function scanDevicesWithServices() {
    try {
        log('开始扫描指定服务设备...', 'system');
                
        document.getElementById('statusIndicator').className = 'status-indicator status-scanning';
        document.getElementById('statusText').textContent = '正在扫描...';

        bluetoothDevice = await navigator.bluetooth.requestDevice({
            filters: [{ services: [SERVICE_UUID] }],
            optionalServices: [SERVICE_UUID]
        });

        log(`找到目标设备: ${bluetoothDevice.name || '未知设备'}`, 'system');

        addDevice(bluetoothDevice);
                
        bluetoothDevice.addEventListener('gattserverdisconnected', onDisconnected);
                
        await doRealBleConnect(bluetoothDevice);

    } catch (error) {
        if (error.name !== 'NotFoundError') {
            log('扫描失败: ' + error.message, 'system');
        }
        document.getElementById('statusIndicator').className = 'status-indicator status-disconnected';
        document.getElementById('statusText').textContent = '扫描取消';
    }
}

// 添加设备到列表
function addDevice(device) {
    const existingIndex = devices.findIndex(d => d.id === device.id);
    if (existingIndex !== -1) {
    // 更新现有设备信息
    devices[existingIndex] = device;
    log('✅ 设备信息已更新', 'system');
    } else {
    devices.push(device);
    log('➕ 新设备已添加到列表', 'system');
    }
            
    updateDeviceList();
}
        
// 连接设备并获取服务（重置所有变量）
async function doRealBleConnect(device) {
    try {
        log('正在建立GATT连接...', 'system');
                        
        // ⭐ 关键：重置所有连接变量
        gattServer = null;
        notifyCharacteristic = null;
        writeCharacteristic = null;
                        
        gattServer = await device.gatt.connect();
        log('✅ GATT连接成功！', 'received');
        
        // 更新UI
        document.getElementById('statusIndicator').className = 'status-indicator status-connected';
        document.getElementById('statusText').textContent = `已连接: ${device.name}`;
        // document.getElementById('dataSection').classList.add('active');
        document.getElementById('sendBtn').disabled = false;
        
        // 获取服务
        log('正在查找服务...', 'system');
        const service = await gattServer.getPrimaryService(SERVICE_UUID);
        log('✅ 找到数据透传服务', 'received');
        
        // 获取Notify特征
        log('正在获取Notify特征...', 'system');
        notifyCharacteristic = await service.getCharacteristic(NOTIFY_CHARACTERISTIC_UUID);
        await notifyCharacteristic.startNotifications();
        notifyCharacteristic.addEventListener('characteristicvaluechanged', handleNotification);
        log('✅ Notify特征已开启（监听中）', 'received');
        
        // 获取Write特征
        log('正在获取Write特征...', 'system');
        writeCharacteristic = await service.getCharacteristic(WRITE_CHARACTERISTIC_UUID);
        log('✅ Write特征已开启', 'received');
        
        log('🎉 所有服务和特征已就绪！', 'received');
                        
        updateDeviceList(); // 更新列表显示连接状态
        
    } catch (error) {
        log('❌ 服务获取失败: ' + error.message, 'received');
        alert('连接失败: ' + error.message);
                        
        // ⭐ 失败时重置变量
        gattServer = null;
        notifyCharacteristic = null;
        writeCharacteristic = null;
    }
}
        
/**
 * 切换自动请求的运行/暂停状态
 */
function toggleAutoRequest() {
    const btn = document.getElementById('autoRequestBtn');
        
    // 点击暂停的分支
    if (isAutoRequestRunning) {
        stopAutoRequest();
        btn.textContent = "✅ 确认";
        btn.className = "btn-primary";
        log('已停止自动数据请求', 'system');
        return;
    }
        
    // 点击启动自动请求的分支：先检查连接状态
    if (!gattServer || !gattServer.connected || !writeCharacteristic) {
        alert('请先完成设备连接，确保所有服务和特征就绪后再启动自动请求');
        return;
    }
        
    // 启动自动请求
    isAutoRequestRunning = true;
    btn.textContent = "⏸️ 暂停";
    btn.className = "btn-warning";
    log('已启动定时自动数据请求，每3秒向设备发送查询指令', 'system');
                    
    // 首次立即发送一次请求，之后每3秒循环
    sendAutoRequestFrame();
    autoRequestTimer = setInterval(sendAutoRequestFrame, 3000);
}
        
/**
 * 停止所有自动请求相关的定时器，重置状态
 */
function stopAutoRequest() {
    isAutoRequestRunning = false;
        
    // 清除3秒循环定时器
    if (autoRequestTimer) {
        clearInterval(autoRequestTimer);
        autoRequestTimer = null;
    }
        
    // 清除当前正在等待的10秒超时定时器
    if (requestTimeoutTimer) {
        clearTimeout(requestTimeoutTimer);
        requestTimeoutTimer = null;
    }
}
        
/**
 * 发送固定的自动查询报文，同时启动10秒超时计时
 */
async function sendAutoRequestFrame() {
    if (!writeCharacteristic || !gattServer.connected) {
        stopAutoRequest();
        document.getElementById('autoRequestBtn').textContent = "✅ 确认";
        document.getElementById('autoRequestBtn').className = "btn-primary";
        log('连接已断开，自动请求已停止', 'system');
        return;
    }
        
    try {
        // 先清除上一次未执行的超时定时器
        if (requestTimeoutTimer) {
            clearTimeout(requestTimeoutTimer);
        }
        
        // 发送指定的请求帧
        await writeCharacteristic.writeValue(AUTO_REQUEST_FRAME);
        log(`📤 自动请求发送: 7E 10 00 46 61 00 00 FF DA 0D`, 'sent');
        
        // 启动10秒超时定时器，超时后自动重置等待下一个3秒周期的请求
        requestTimeoutTimer = setTimeout(() => {
            log('⚠️ 10秒内未收到任何应答报文，本次请求超时', 'system');
        }, 10000);
        
    } catch (error) {
        log(`自动请求发送失败: ${error.message}`, 'system');
    }
}
     
// 处理接收到的通知
function handleNotification(event) {
    // 直接获取原始字节数据，不做TextDecoder解码转ASCII
    const value = event.target.value;
    const newBytes = new Uint8Array(value.buffer);
                    
    // 把新接收到的字节追加到缓存区末尾
    rxBuffer = concatUint8Array(rxBuffer, newBytes);
                    
    // 循环处理缓存区，识别完整报文
    while (true) {
        // 1. 找到起始符0x7E的位置
        const headerIndex = rxBuffer.indexOf(FRAME_HEADER);
        // 如果没找到起始符，清空无效前缀，退出等待下一批数据
        if (headerIndex === -1) {
            rxBuffer = new Uint8Array(0);
            break;
        }
        // 如果起始符不在缓存区最开头，丢弃前面无效的字节
        if (headerIndex > 0) {
            rxBuffer = rxBuffer.subarray(headerIndex);
        }
                        
        // 2. 检查缓存区长度是否足够拿到报文头的基础字段
        // 基础头长度：1起始符 + 1版本号 + 1地址码 +1功能码 +1返回码 +2长度码 = 6字节
        if (rxBuffer.length < 6) {
            break; // 数据不足，等待后续分包补充
        }
                        
        // 3. 解析长度码：占2字节，小端序读取数据内容总长度
        const dataLength = (rxBuffer[5] << 8) | rxBuffer[6];
        // 计算整帧报文的总长度：1起始符 + 1版本号 + 1地址码 +1功能码 +1返回码 +2长度码 + 数据内容长度 +2CRC校验码 +1结束符
        const totalFrameLen = 7 + dataLength + 2 + 1;
        // 如果缓存区总长度不足整帧长度，等待后续分包补充
        if (rxBuffer.length < totalFrameLen) {
            break;
        }
                        
        // 4. 截取一帧完整的报文
        const fullFrame = rxBuffer.subarray(0, totalFrameLen);
        // 把已处理的完整报文从缓存区移除，剩余字节留作下一次处理
        rxBuffer = rxBuffer.subarray(totalFrameLen);
                        
        // ---------- 开始执行报文校验逻辑 ----------
        const version = fullFrame[1];
        const addrCode = fullFrame[2];
        const funcCode = fullFrame[3];
        const returnCode = fullFrame[4];
                        
        // 校验功能码必须是0x61
        if (funcCode !== 0x61) {
            const errHex = Array.from(fullFrame).map(b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
            log(`❌ 报文错误：功能码非61，原始帧：${errHex}`, 'system');
            continue;
        }
        // 校验返回码必须是0x00
        if (returnCode !== 0x00) {
            const errHex = Array.from(fullFrame).map(b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
            log(`❌ 报文错误：返回码非00，原始帧：${errHex}`, 'system');
            continue;
        }
                        
        // 计算CRC-16/XMODEM校验值
        // 校验范围：除了起始符(第0位)、校验码(倒数第2、3位)、结束符(倒数第1位)之外的所有字节
        const crcCalcData = fullFrame.subarray(1, totalFrameLen - 3);
        const calcCrc = crc16Xmodem(crcCalcData);
        // 提取帧内自带的校验码（小端序）
        const recvCrc = (fullFrame[totalFrameLen - 3] << 8) | fullFrame[totalFrameLen - 2];
        if (calcCrc !== recvCrc) {
            const errHex = Array.from(fullFrame).map(b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
            log(`❌ 报文错误：CRC校验异常，计算值:${calcCrc.toString(16).toUpperCase()} 接收值:${recvCrc.toString(16).toUpperCase()} 原始帧：${errHex}`, 'system');
            continue;
        }
                        
        // 5. 提取纯数据内容部分：跳过头部7字节，取对应长度的数据
        const payloadData = fullFrame.subarray(7, 7 + dataLength);
        // 转换为十六进制字符串用于日志输出
        const fullFrameHex = Array.from(fullFrame).map(b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
        const payloadHex = Array.from(payloadData).map(b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
        // 日志输出仅展示十六进制，不再附带多余的ASCII转换内容
        log(`📥 接收完整报文 [Notify]: ${fullFrameHex}`, 'received');
        log(`✅ 报文解析成功，提取待解析数据内容: ${payloadHex}`, 'received');
        // 后续可以在这里直接操作payloadData变量，完成后续自定义解析逻辑
        // 【新增】调用解析函数
        const parsedData = parseBatteryData(payloadData);
        if (parsedData) {
            // 这里可以选择将 parsedData 显示在界面上，或者存入全局变量供图表使用
            // 为了演示将其转换为 JSON 字符串打印在日志中
            // 注意：数据量大只打印几个关键字段，避免日志卡顿
            // 自动请求分支：收到合法完整报文，清除当前10秒超时定时器
            if (isAutoRequestRunning && requestTimeoutTimer) {
                clearTimeout(requestTimeoutTimer);
                log('✅ 已收到完整应答报文，本次请求完成', 'received');
            }
            log(`📊 解析结果: SOC=${parsedData.soc}%, TotalV=${parsedData.totalVoltage}V, Current=${parsedData.current}A`, 'system');
        
            updateBmsInfoUI(parsedData);
                            
            // 如果需要查看完整结构化数据，可以取消下面这行的注释
            // console.log("完整解析对象:", parsedData);
                            
            // TODO: 在这里触发界面更新，例如 updateUI(parsedData);
        }
    }
}

// 工具：拼接两个Uint8Array数组
function concatUint8Array(arr1, arr2) {
    const merged = new Uint8Array(arr1.length + arr2.length);
    merged.set(arr1, 0);
    merged.set(arr2, arr1.length);
    return merged;
}

// 工具：CRC-16/XMODEM校验实现
function crc16Xmodem(data) {
    let crc = 0x0000;
    const polynomial = 0x1021;
    for (let i = 0; i < data.length; i++) {
        crc ^= (data[i] << 8);
        for (let j = 0; j < 8; j++) {
            crc = (crc << 1) ^ ((crc & 0x8000) ? polynomial : 0);
        }
    }
    return crc & 0xFFFF;
}        
        
// 发送数据
async function sendData() {
    const input = document.getElementById('sendData').value.trim();
    if (!input) {
        alert('请输入要发送的数据');
        return;
    }
        
    if (!writeCharacteristic) {
        alert('Write特征未开启，请先连接设备');
        return;
    }
        
    try {
        let data;
                        
        if (/^[0-9a-fA-F\s]+$/.test(input)) {
            const hexString = input.replace(/\s+/g, '');
            const bytes = [];
            for (let i = 0; i < hexString.length; i += 2) {
                bytes.push(parseInt(hexString.substr(i, 2), 16));
            }
            data = new Uint8Array(bytes);
            log(`📤 发送 [Write]: ${input}`, 'sent');
        } else {
            data = new TextEncoder().encode(input);
            log(`📤 发送 [Write]: ${input}`, 'sent');
        }
        
        await writeCharacteristic.writeValue(data);
        document.getElementById('sendData').value = '';
        
    } catch (error) {
        log('❌ 发送失败: ' + error.message, 'received');
        alert('发送失败: ' + error.message);
    }
}
        
// 断开连接（完全重置）
function disconnect() {
    // if (bluetoothDevice && bluetoothDevice.gatt.connected) {
    //     bluetoothDevice.gatt.disconnect();
    // }
    if (bluetoothDevice && bluetoothDevice.gatt && bluetoothDevice.gatt.connected) {
        bluetoothDevice.gatt.disconnect();
    }
}
        
// 断开连接处理（完全重置所有变量）
function onDisconnected() {
    log('⚠️ 设备已断开连接', 'system');
                    
    // ⭐ 关键：完全重置所有变量
    bluetoothDevice = null;
    gattServer = null;
    notifyCharacteristic = null;
    writeCharacteristic = null;
                    
    // 更新UI
    document.getElementById('statusIndicator').className = 'status-indicator status-disconnected';
    document.getElementById('statusText').textContent = '未连接';
    // document.getElementById('dataSection').classList.remove('active');
    document.getElementById('sendBtn').disabled = true;
                    
    updateDeviceList(); // 更新列表显示断开状态
    // 断开时自动停止自动请求，重置按钮状态 --------
    if (isAutoRequestRunning) {
        stopAutoRequest();
        document.getElementById('autoRequestBtn').textContent = "✅ 确认";
        document.getElementById('autoRequestBtn').className = "btn-primary";
        log('设备断开连接，自动请求已自动停止', 'system');
    }
}
                