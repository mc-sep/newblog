/* ===========================================
   UptimeRobot 服务状态卡片
   - 首次读取失败（HTTP 错误 / 超时 / 断网）时，直接在卡片内显示原因与「重试」按钮
   - 请求带超时，避免一直停在「检查中…」白等
   =========================================== */
class UptimeStatus {
    constructor() {
        this.isInitialized = false;
        this.timer = null;
        this.loading = false;
        this.hasData = false;          // 本轮是否已经成功拿到过数据
        this.requestTimeout = 7000;    // 单次请求最长等待时间
        this.apiKey = 'ur3220585-91688fe5868046d629e37879';//你的api密钥
        this.apiUrl = 'https://api.uptimerobot.com/v2/getMonitors';
        this.config = {
            statusText: {
                normal: '正常',
                warning: '异常',
                error: '故障',
                loading: '检查中...',
                unknown: '未知',
                noApi: '未配置API',
                apiError: 'API错误',
                networkError: '网络错误',
                noService: '无监控服务'
            }
        };
        this.init();
    }

    init() {
        // 等待DOM加载完成
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => this.initStatus());
        } else {
            this.initStatus();
        }

        // Pjax兼容
        document.addEventListener('pjax:complete', () => this.initStatus());
    }

    initStatus() {
        const uptimeCard = document.querySelector('.uptime-dashboard');
        if (!uptimeCard) return;

        const container = document.getElementById('uptimeServices');
        if (!container) return;

        this.isInitialized = true;
        // pjax 换页后容器是新的：状态重置，并立刻铺骨架屏（不要先空着）
        this.hasData = false;
        this.loading = false;
        this.renderSkeleton();
        this.setSummary('加载中…');

        this.bindRetry(container);
        this.fetchServices();

        // 设置定时刷新（先清理旧定时器，避免 pjax 多次进入时叠加）
        if (this.timer) clearInterval(this.timer);
        this.timer = setInterval(() => {
            if (this.isInitialized) {
                this.fetchServices();
            }
        }, 30000); // 30秒刷新一次
    }

    /* 重试按钮：事件委托绑在容器上，容器换了要重绑，用标记位防重复 */
    bindRetry(container) {
        if (container.__uptimeRetryBound) return;
        container.__uptimeRetryBound = true;
        container.addEventListener('click', (event) => {
            const btn = event.target.closest ? event.target.closest('.uptime-retry') : null;
            if (!btn) return;
            event.preventDefault();
            this.retry();
        });
    }

    retry() {
        if (this.loading) return;
        this.renderSkeleton();
        this.setSummary('加载中…');
        this.fetchServices();
    }

    async fetchServices() {
        if (this.loading) return;
        const container = document.getElementById('uptimeServices');
        if (!container) return;

        this.loading = true;
        try {
            const servicesData = await this.getServicesData();
            this.hasData = true;
            if (!servicesData || servicesData.length === 0) {
                // 接口通了但没有监控项：这是「正常但空」，不是错误
                container.innerHTML = '<div class="uptime-empty">还没有添加监控项</div>';
                this.setSummary('无监控服务');
                return;
            }
            this.renderServices(servicesData);
            this.updateSummary(servicesData);
        } catch (error) {
            console.warn('获取服务状态失败:', error && error.message);
            if (this.hasData) {
                // 已经显示过数据：保留旧列表，只在汇总处轻声提示，不把列表打空
                this.setSummary('更新失败');
            } else {
                this.renderError(error);
                this.setSummary('加载失败');
            }
        } finally {
            this.loading = false;
        }
    }

    async getServicesData() {
        const requestData = {
            api_key: this.apiKey,
            format: "json",
            logs: 1
        };

        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        let timer = 0;
        if (controller) {
            timer = setTimeout(() => {
                try {
                    controller.abort();
                } catch (err) {
                    /* 忽略 */
                }
            }, this.requestTimeout);
        }

        try {
            const response = await fetch(this.apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(requestData),
                cache: 'no-store',
                signal: controller ? controller.signal : undefined
            });

            if (!response.ok) {
                const httpError = new Error('HTTP error! status: ' + response.status);
                httpError.httpStatus = response.status;
                throw httpError;
            }

            let data;
            try {
                data = await response.json();
            } catch (parseError) {
                const badJson = new Error('返回内容不是合法 JSON');
                badJson.badPayload = true;
                throw badJson;
            }

            if (!data || data.stat !== 'ok') {
                const apiError = new Error(
                    'API error: ' + ((data && data.error && data.error.message) || 'Unknown error')
                );
                apiError.apiMessage = true;
                throw apiError;
            }

            if (!data.monitors || data.monitors.length === 0) {
                return [];
            }

            // 转换UptimeRobot数据格式
            return data.monitors.map(monitor => ({
                id: monitor.id,
                name: monitor.friendly_name,
                status: this.mapUptimeStatus(monitor.status),
                uptime: parseFloat(monitor.all_time_uptime_ratio || '0'),
                url: monitor.url
            }));
        } catch (error) {
            if (error && (error.name === 'AbortError' || error.code === 20)) {
                const timeoutError = new Error('请求超时');
                timeoutError.timeout = true;
                throw timeoutError;
            }
            throw error;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    mapUptimeStatus(uptimeStatus) {
        // UptimeRobot状态映射
        // 0: paused, 1: not checked yet, 2: up, 8: seems down, 9: down
        switch (uptimeStatus) {
            case 2:
                return 'normal';
            case 8:
                return 'warning';
            case 9:
                return 'error';
            case 0:
                return 'unknown';
            default:
                return 'loading';
        }
    }

    /* 加载骨架：卡片一出现就有占位，不会空一截再跳变 */
    renderSkeleton() {
        const container = document.getElementById('uptimeServices');
        if (!container) return;
        container.innerHTML =
            '<div class="uptime-skeleton"></div>' +
            '<div class="uptime-skeleton"></div>' +
            '<div class="uptime-skeleton"></div>';
    }

    /* 失败态：错误原因 + 重试按钮 */
    renderError(error) {
        const container = document.getElementById('uptimeServices');
        if (!container) return;

        container.innerHTML = `
            <div class="uptime-error">
                <div class="uptime-error-line">
                    <i class="fas fa-triangle-exclamation"></i>
                    <span class="uptime-error-text">${this.describeError(error)}</span>
                </div>
                <button type="button" class="uptime-retry">
                    <i class="fas fa-rotate-right"></i><span>重试</span>
                </button>
            </div>
        `;
    }

    describeError(error) {
        if (!error) return '未知错误';
        if (error.httpStatus) return 'HTTP 错误：' + error.httpStatus;
        if (error.timeout) return '请求超时';
        if (error.badPayload) return '返回数据解析失败';
        if (error.apiMessage) return error.message.replace('API error: ', '接口错误：');
        return '网络错误';
    }

    renderServices(services) {
        const container = document.getElementById('uptimeServices');
        if (!container) return;

        container.innerHTML = services.map(service => `
            <div class="service-item" data-service="${service.id}">
                <div class="service-name">${service.name}</div>
                <div class="service-status">
                    <span class="status-indicator status-${service.status}"></span>
                    <span class="status-text">${this.getStatusText(service.status)}</span>
                </div>
            </div>
        `).join('');
    }

    setSummary(text) {
        const summaryElement = document.getElementById('uptimeSummary');
        if (!summaryElement) return;
        summaryElement.innerHTML = `<span class="summary-text">${text}</span>`;
    }

    updateSummary(services) {
        const summaryElement = document.getElementById('uptimeSummary');
        if (!summaryElement) return;

        if (services.length === 0) {
            this.setSummary('无监控服务');
            return;
        }

        const totalServices = services.length;
        const normalServices = services.filter(s => s.status === 'normal').length;
        const warningServices = services.filter(s => s.status === 'warning').length;
        const errorServices = services.filter(s => s.status === 'error').length;

        let summaryText = '';
        if (errorServices > 0) {
            summaryText = `${errorServices}个服务异常`;
        } else if (warningServices > 0) {
            summaryText = `${warningServices}个服务警告`;
        } else if (normalServices === totalServices) {
            summaryText = '所有服务正常';
        } else {
            summaryText = `${normalServices}/${totalServices}个服务正常`;
        }

        this.setSummary(summaryText);
    }

    getStatusText(status) {
        const statusMap = this.config.statusText;
        return statusMap[status] || statusMap.unknown;
    }
}

// 初始化
new UptimeStatus();
