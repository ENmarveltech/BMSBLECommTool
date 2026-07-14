/**
 * 解析电池BMS数据报文 payload
 * @param {Uint8Array} data - 纯数据内容部分（不包含帧头、长度、CRC、帧尾）
 * @returns {Object} 解析后的数据对象
 */
function parseBatteryData(data) {
    // 使用 DataView 进行读取，假设多字节数据为大端序 (Big-Endian)
    // 如果实际设备是小端序，请将下面所有 getUint16/getInt16 的第二个参数改为 true
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let offset = 0;

    const result = {};

    try {
        // 1. 基础标识
        result.dataFlag = view.getUint8(offset); offset += 1;
        result.deviceAddr = view.getUint8(offset); offset += 1;
                
        // 2. 电芯数量 M
        const cellCountM = view.getUint8(offset); offset += 1;
        result.cellCount = cellCountM;

        // 3. 电芯电压 (M个，每个2字节, 单位 0.001V)
        result.cellVoltages = [];
        for (let i = 0; i < cellCountM; i++) {
            const rawVolts = view.getUint16(offset, false); // false = Big-Endian
            result.cellVoltages.push(rawVolts * 0.001);
            offset += 2;
        }

        // 4. 温度数量 N
        const tempCountN = view.getUint8(offset); offset += 1;
        result.tempCount = tempCountN;

        // 5. 电芯温度 (N-2 个电芯温度 + 环境 + 功率 = N个温度信息)
        result.temperatures = [];
        // 先读前 N-2 个电芯温度
        const coreTempCount = tempCountN - 2; 
        for (let i = 0; i < coreTempCount; i++) {
            const rawTemp = view.getInt16(offset, false); // 温度可能有负数，用 getInt16
            result.temperatures.push({ type: 'cell', index: i + 1, value: (rawTemp - 2731) * 0.1 });
            offset += 2;
        }
        // 环境温度
        const envTempRaw = view.getInt16(offset, false);
        result.envTemp = (envTempRaw - 2731) * 0.1;
        offset += 2;
        // 功率温度
        const powerTempRaw = view.getInt16(offset, false);
        result.powerTemp = (powerTempRaw - 2731) * 0.1;
        offset += 2;

        // 6. 基本电气参数
        result.current = view.getInt16(offset, false) * 0.01; offset += 2; // 充放电流 0.01A
        result.totalVoltage = view.getUint16(offset, false) * 0.01; offset += 2; // 电池总压 0.01V
        result.remainingCapacity = view.getUint16(offset, false) * 0.01; offset += 2; // 剩余容量 0.01Ah

        // 7. 自定义量 K (固定为6?) 和后续参数
        const customK = view.getUint8(offset); offset += 1; 
        result.batteryCapacity = view.getUint16(offset, false) * 0.01; offset += 2; // 电池容量 0.01Ah
        result.soc = view.getUint16(offset, false) * 0.1; offset += 2; // SOC 1‰ -> 换算成%需除以10，或者保留千分比
        result.ratedCapacity = view.getUint16(offset, false) * 0.01; offset += 2; // 额定容量 0.01Ah
        result.cycleCount = view.getUint16(offset, false); offset += 2; // 循环次数
        result.soh = view.getUint16(offset, false) * 0.1; offset += 2; // SOH 1‰
        result.portVoltage = view.getUint16(offset, false) * 0.01; offset += 2; // 端口电压 0.01V

        // 8. 告警状态位 (M个电芯电压告警)
        result.cellVoltageAlarms = [];
        for (let i = 0; i < cellCountM; i++) {
            result.cellVoltageAlarms.push(view.getUint8(offset));
            offset += 1;
        }

        // 9. 温度告警 (N个温度告警: N-2电芯 + 环境 + 功率)
        result.tempAlarms = [];
        for (let i = 0; i < tempCountN; i++) {
            result.tempAlarms.push(view.getUint8(offset));
            offset += 1;
        }
                
        // 10. 其他单项告警
        result.currentAlarm = view.getUint8(offset); offset += 1;
        result.totalVolAlarm = view.getUint8(offset); offset += 1;
                
        // 11. 系统状态与开关状态
        result.systemStatus = view.getUint8(offset); offset += 1; // 见表13
        result.switchStatus = view.getUint8(offset); offset += 1; // 见表14

        // 12. 自定义告警量 P
        const alarmCountP = view.getUint8(offset); offset += 1;
        result.customAlarmCount = alarmCountP;
                
        // 告警事件 P 个
        result.alarmEvents = [];
        for (let i = 0; i < alarmCountP; i++) {
            result.alarmEvents.push(view.getUint8(offset)); // 见表15
            offset += 1;
        }

        // 13. 均衡状态 X = M/8 (向上取整)
        const balanceStateCount = Math.ceil(cellCountM / 8);
        result.balanceStates = [];
        for (let i = 0; i < balanceStateCount; i++) {
            result.balanceStates.push(view.getUint8(offset)); // 见表16
            offset += 1;
        }

        // 14. 断线状态 X = M/8 (向上取整)
        const breakWireCount = Math.ceil(cellCountM / 8);
        result.breakWireStates = [];
        for (let i = 0; i < breakWireCount; i++) {
            result.breakWireStates.push(view.getUint8(offset)); // 见表17
            offset += 1;
        }

        // 检查是否还有剩余未解析字节（可选，用于调试）
        if (offset !== data.length) {
            console.warn(`解析警告: 数据未完全读完，剩余 ${data.length - offset} 字节`);
        }

    } catch (e) {
        console.error("数据解析出错:", e);
        return null;
    }

    return result;
}

/**
 * 根据告警码返回对应的 CSS 类名
 * @param {number} alarmCode - 告警码 (0x00, 0x01, 0x02, 0xF0)
 * @returns {string} CSS 类名字符串
 */
function getAlarmStatusClass(alarmCode) {
    switch (alarmCode) {
        case 0x00: return 'status-normal';       // 正常
        case 0x01: return 'status-warning-low';  // 下限告警 (橙色)
        case 0x02: return 'status-warning-high'; // 上限告警 (红色)
        case 0xF0: return 'status-unknown';      // 未知 (灰色)
        default:   return 'status-normal';       // 默认正常
    }
}
        
/**
 * 根据告警码返回对应的容器修饰类名（用于底部边框等装饰）
 */
function getAlarmContainerClass(alarmCode) {
    if (alarmCode === 0x00) return 'normal';
    if (alarmCode === 0x01) return 'warn-low';
    if (alarmCode === 0x02) return 'warn-high';
    return '';
}
        
/**
 * 解析系统状态字节 (System Status)
 * @param {number} statusByte - 系统状态原始字节
 * @returns {string} 状态描述字符串
 */
function parseSystemStatus(statusByte) {
    const statuses = [];
    if (statusByte & (1 << 0)) statuses.push("放电");
    if (statusByte & (1 << 1)) statuses.push("充电");
    if (statusByte & (1 << 2)) statuses.push("浮充");
    // Bit 3 预留
    if (statusByte & (1 << 4)) statuses.push("待机");
    if (statusByte & (1 << 5)) statuses.push("关机");
    // Bit 6-7 预留
                    
    return statuses.length > 0 ? statuses.join(" | ") : "未知";
}
        
/**
 * 解析开关状态字节 (Switch Status)
 * @param {number} switchByte - 开关状态原始字节
 * @returns {string} 状态描述字符串
 */
function parseSwitchStatus(switchByte) {
    const switches = [];
    // 通常 1 表示开启/闭合，0 表示关闭/断开，具体视硬件定义而定，此处假设 1 为开启
    if (switchByte & (1 << 0)) switches.push("放电开关: 开"); else switches.push("放电开关: 关");
    if (switchByte & (1 << 1)) switches.push("充电开关: 开"); else switches.push("充电开关: 关");
    if (switchByte & (1 << 2)) switches.push("限流开关: 开"); else switches.push("限流开关: 关");
    if (switchByte & (1 << 3)) switches.push("加热开关: 开"); else switches.push("加热开关: 关");
    // Bit 4-7 预留
                    
    return switches.join("    ");
}
        
/**
 * 解析8个告警事件字节，返回触发的告警名称列表
 * @param {Array<number>} alarmEvents - 长度为8的数组，对应告警事件1-8
 * @returns {Array<string>} 触发的告警名称列表
 */
function parseAlarmEvents(alarmEvents) {
    if (!alarmEvents || alarmEvents.length < 8) return [];
                    
    const triggeredAlarms = [];
    const addAlarm = (byteIndex, bitIndex, name) => {
        // 检查第 byteIndex 个字节的第 bitIndex 位是否为1
        if (alarmEvents[byteIndex] & (1 << bitIndex)) {
            triggeredAlarms.push(name);
        }
    };
        
    // 告警事件1 (索引0)
    addAlarm(0, 0, "电压传感失效");
    addAlarm(0, 1, "温度传感失效");
    addAlarm(0, 2, "电流传感失效");
    addAlarm(0, 3, "按键开关失效");
    addAlarm(0, 4, "电芯压差失效");
    addAlarm(0, 5, "充电开关失效");
    addAlarm(0, 6, "放电开关失效");
    addAlarm(0, 7, "限流开关失效");
        
    // 告警事件2 (索引1)
    addAlarm(1, 0, "单体高压告警");
    addAlarm(1, 1, "单体过压保护");
    addAlarm(1, 2, "单体低压告警");
    addAlarm(1, 3, "单体欠压保护");
    addAlarm(1, 4, "总压高压告警");
    addAlarm(1, 5, "总压过压保护");
    addAlarm(1, 6, "总压低压告警");
    addAlarm(1, 7, "总压欠压保护");
        
    // 告警事件3 (索引2) - 充电温度相关
    addAlarm(2, 0, "充电高温告警");
    addAlarm(2, 1, "充电过温保护");
    addAlarm(2, 2, "充电低温告警");
    addAlarm(2, 3, "充电欠温保护");
    addAlarm(2, 4, "放电高温告警");
    addAlarm(2, 5, "放电过温保护");
    addAlarm(2, 6, "放电低温告警");
    addAlarm(2, 7, "放电欠温保护");
        
    // 告警事件4 (索引3) - 环境/功率/加热
    addAlarm(3, 0, "环境高温告警");
    addAlarm(3, 1, "环境过温保护");
    addAlarm(3, 2, "环境低温告警");
    addAlarm(3, 3, "环境欠温保护");
    addAlarm(3, 4, "功率过温保护");
    addAlarm(3, 5, "功率高温告警");
    addAlarm(3, 6, "电芯低温加热中");
    addAlarm(3, 7, "二级脱扣保护");
        
    // 告警事件5 (索引4) - 电流/短路
    addAlarm(4, 0, "充电过流告警");
    addAlarm(4, 1, "充电过流保护");
    addAlarm(4, 2, "放电过流告警");
    addAlarm(4, 3, "放电过流保护");
    addAlarm(4, 4, "瞬态过流保护");
    addAlarm(4, 5, "输出短路保护");
    addAlarm(4, 6, "瞬态过流锁定");
    addAlarm(4, 7, "输出短路锁定");
        
    // 告警事件6 (索引5) - 容量/连接
    addAlarm(5, 0, "充电高压保护");
    addAlarm(5, 1, "间歇补电等待");
    addAlarm(5, 2, "剩余容量告警");
    addAlarm(5, 3, "剩余容量保护");
    addAlarm(5, 4, "电芯低压禁充");
    addAlarm(5, 5, "输出反接保护");
    addAlarm(5, 6, "输出连接故障");
    // Bit 7 内部位忽略
        
    // 告警事件7 (索引6) - 充电等待
    // Bit 0-3 内部位忽略
    addAlarm(6, 4, "自动充电等待");
    addAlarm(6, 5, "手动充电等待");
    // Bit 6-7 内部位忽略
        
    // 告警事件8 (索引7) - 系统故障
    addAlarm(7, 0, "EEPROM存储故障");
    addAlarm(7, 1, "RTC时钟故障");
    addAlarm(7, 2, "电压校准未做");
    addAlarm(7, 3, "电流校准未做");
    addAlarm(7, 4, "零点校准未做");
    addAlarm(7, 5, "万年历未同步");
    // Bit 6-7 内部位忽略
        
    return triggeredAlarms;
}
        
/**
 * 获取指定电芯索引的均衡和断线状态
 * @param {number} cellIndex - 电芯索引 (0-based, 即电芯1对应0)
 * @param {Array<number>} balanceBytes - 均衡状态字节数组
 * @param {Array<number>} disconnectBytes - 断线状态字节数组
 * @returns {Object} { isBalancing: boolean, isDisconnected: boolean }
 */
function getCellStatus(cellIndex, balanceBytes, disconnectBytes) {
    let isBalancing = false;
    let isDisconnected = false;
        
    // 计算该电芯位于第几个字节 (每字节8个电芯)
    const byteIndex = Math.floor(cellIndex / 8);
    // 计算在该字节中的第几位 (0-7)
    const bitIndex = cellIndex % 8;
        
    // 检查均衡状态
    if (balanceBytes && balanceBytes[byteIndex]) {
        if (balanceBytes[byteIndex] & (1 << bitIndex)) {
            isBalancing = true;
        }
    }
        
    // 检查断线状态
    if (disconnectBytes && disconnectBytes[byteIndex]) {
        if (disconnectBytes[byteIndex] & (1 << bitIndex)) {
            isDisconnected = true;
        }
    }
        
    return { isBalancing, isDisconnected };
}
        