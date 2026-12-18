package com.shenglu.escape;

/**
 * 车载入口：与主程序共用同一套 Web 资源，只是打开时进入大按钮、语音优先的车载界面。
 * 系统里会出现“生路 · 车载”图标，方便固定在车机桌面或手机支架场景直接启动。
 */
public class CarActivity extends MainActivity {
    @Override
    protected boolean startInCarMode() {
        return true;
    }
}
