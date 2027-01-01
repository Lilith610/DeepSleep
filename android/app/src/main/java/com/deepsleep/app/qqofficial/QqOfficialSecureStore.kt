package com.deepsleep.app.qqofficial

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 只把密钥/Token 的密文放进 SharedPreferences。
 * 加密密钥由 Android Keystore 生成且不可导出，卸载应用后随 Keystore 一起失效。
 */
object QqOfficialSecureStore {
    private const val PREFS = "qq_official_secure"
    private const val KEY_ALIAS = "deepsleep_qq_official_aes_v1"
    private const val TRANSFORM = "AES/GCM/NoPadding"
    private const val TAG_BITS = 128

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    @Synchronized
    fun put(context: Context, name: String, value: String): Boolean {
        return try {
            val cipher = Cipher.getInstance(TRANSFORM)
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val iv = cipher.iv
            val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            val payload = byteArrayOf(1) + iv + encrypted
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(name, Base64.encodeToString(payload, Base64.NO_WRAP))
                .commit()
        } catch (_: Throwable) {
            false
        }
    }

    @Synchronized
    fun get(context: Context, name: String): String? {
        return try {
            val encoded = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(name, null) ?: return null
            val payload = Base64.decode(encoded, Base64.NO_WRAP)
            if (payload.isEmpty() || payload[0].toInt() != 1 || payload.size < 13) return null
            val iv = payload.copyOfRange(1, 13)
            val ciphertext = payload.copyOfRange(13, payload.size)
            val cipher = Cipher.getInstance(TRANSFORM)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(TAG_BITS, iv))
            String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        } catch (_: Throwable) {
            null
        }
    }

    @Synchronized
    fun remove(context: Context, name: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(name).apply()
    }
}
