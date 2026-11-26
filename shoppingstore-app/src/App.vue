<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:45
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-10 21:18:47
 * @FilePath: \shoppingstore-app\src\App.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <!-- 缓存一级路由 -->
  <router-view #default="{ Component }">
    <keep-alive include="Home">
      <component :is="Component"></component>
    </keep-alive>
  </router-view>
</template>

<script setup>
import { provide } from "vue";
provide("BASE_URL", import.meta.env.VITE_API_URL);
</script>

<style></style>
