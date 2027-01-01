package com.deepsleep.app.qqofficial

import okhttp3.ConnectionPool
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

/** 全局唯一 OkHttpClient：一个连接池、统一超时，供 REST / 文件上传 / WebSocket 共用。 */
object QqOfficialHttp {
    val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(90, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .callTimeout(95, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .connectionPool(ConnectionPool(5, 5, TimeUnit.MINUTES))
            .pingInterval(20, TimeUnit.SECONDS)
            .build()
    }
}
