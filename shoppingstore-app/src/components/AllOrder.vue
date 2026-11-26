<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-04-15 09:02:25
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-24 19:09:43
 * @FilePath: \shoppingstore-app\src\components\AllOrder.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <div
    v-for="(item, index) in orderListData"
    :key="index"
    class="mt-[10px] bg-[white] px-[10px] py-[10px] box-border rounded-[8px]"
  >
    <div class="flex justify-between py-[5px]">
      <div>
        <img
          src="../assets/img/03.png"
          class="w-[16px] h-[16px] align-middle rounded-[50%]"
          alt=""
        />
        <span class="ml-[3px] text-[12px]">玲宝又饿了的店</span>
        <Icon class="align-middle ml-[3px]" size="12" name="arrow" />
      </div>
      <div>
        <span
          v-if="item.order_status === '0' && item.showTime <= 0"
          class="text-[16px] text-gray-400"
          >已取消</span
        >
        <span
          v-else
          class="text-[16px]"
          :class="[
            item.order_status === '3' ? 'text-gray-400' : 'text-primaryColor',
          ]"
          >{{ initRow(statusList, item.order_status) }}</span
        >
      </div>
    </div>
    <div class="flex mt-[10px]">
      <img
        v-lazy="BASE_URL + item.photoList[0].img_url"
        class="w-[100px] h-[100px]"
        alt=""
      />
      <div
        class="ml-[12px] flex-1 overflow-hidden flex flex-col justify-between"
      >
        <div class="font-bold text-[14px] one-line">
          {{ item.product_name }}{{ item.product_detail }}
        </div>
        <div class="text-[12px] text-gray-400 py-[5px]">
          {{ item.product_size }}
        </div>
        <div class="flex-1">
          <span class="text-[12px] border-1 border-solid border-gray-100"
            >假一赔四</span
          >
          <span
            class="text-[12px] ml-[3px] border-1 border-solid border-gray-100"
            >极速退款</span
          >
          <span
            class="text-[12px] ml-[3px] border-1 border-solid border-gray-100"
            >7天无理由退款</span
          >
        </div>
      </div>
      <div class="ml-[8px] flex flex-col items-end">
        <div class="text-[12px]">
          ￥<span class="text-[14px]">{{ item.product_price }}</span>
        </div>
        <span class="text-[12px] box-border text-gray-400 mt-[8px]"
          >x{{ item.product_count }}</span
        >
      </div>
    </div>
    <div>
      <div
        v-if="item.order_status === '1' || item.order_status === '2'"
        class="flex justify-between text-[14px] mt-[8px] px-[10px] py-[5px] box-border rounded-[5px] bg-[#fafafa]"
      >
        <div>
          <Icon name="logistics" class="mr-[5px]" />
          <span>配送信息</span>
        </div>
        <span class="text-gray-400">付款后48小时内发货</span>
      </div>
      <div
        v-else-if="item.order_status === '3'"
        class="text-[14px] font-bold mt-[8px] px-[10px] py-[5px] box-border rounded-[5px] bg-[#fafafa]"
      >
        <span>退款成功</span>
        <span class="ml-[10px]"
          >极速退款成功￥{{ item.product_count * item.product_price }}</span
        >
      </div>
    </div>
    <div class="flex justify-between text-[14px] mt-[15px]">
      <span class="text-gray-400 text-[12px]"
        >共{{ item.product_count }}件</span
      >
      <div class="flex items-end text-[14px]">
        <div class="mr-[3px]">
          <span v-if="item.order_status === '0' && item.showTime <= 0"
            >应付款</span
          >
          <span v-else-if="item.order_status === '0' && item.showTime >= 0"
            >待付款</span
          >
          <span v-else>已支付</span>
        </div>
        ￥
        <span class="text-[16px]"
          >{{ item.product_count * item.product_price.split(".")[0] }} </span
        ><span v-if="item.product_count * item.product_price.split('.')[1] != 0"
          >.{{ item.product_count * item.product_price.split(".")[1] }}</span
        >
      </div>
    </div>
    <div class="mt-[15px] flex justify-end">
      <Button
        v-if="
          item.order_status === '1' ||
          item.order_status === '2' ||
          (item.order_status === '0' && item.showTime >= 0)
        "
        size="small"
        class="rounded-[25px] px-[15px] mr-[8px]"
        >修改地址</Button
      >
      <Button
        v-if="item.order_status === '0' && item.showTime < 0"
        size="small"
        class="rounded-[25px] px-[15px] mr-[8px]"
        >删除订单</Button
      >
      <Button
        v-if="item.order_status === '3'"
        size="small"
        class="rounded-[25px] px-[15px]"
        >查看详情</Button
      >
      <Button
        v-if="item.order_status === '3'"
        size="small"
        class="rounded-[25px] px-[15px]"
        >删除记录</Button
      >
      <Button
        v-if="item.order_status === '1' || item.order_status === '2'"
        size="small"
        class="rounded-[25px] px-[15px]"
        >申请退款</Button
      >

      <Button
        v-if="item.order_status === '0' && item.showTime < 0"
        size="small"
        class="rounded-[25px] px-[15px]"
        >加入购物车</Button
      >
      <Button
        v-if="item.order_status === '0' && item.showTime >= 0"
        size="small"
        class="rounded-[25px] bg-primaryColor text-white px-[15px]"
        >立即支付<span class="ml-[3px]">{{
          item?.lastTime ? item.lastTime : ""
        }}</span></Button
      >
    </div>
  </div>
</template>

<script setup>
import API from "@/API";
import { Icon, Button } from "vant";
import dayjs from "dayjs";
import {
  reactive,
  ref,
  inject,
  defineProps,
  onMounted,
  watch,
  onUnmounted,
  computed,
  watchEffect,
} from "vue";
const BASE_URL = inject("BASE_URL");
const props = defineProps({
  orderList: {
    type: Array,
    required: true,
  },
});
const orderListData = ref(props.orderList);

onMounted(() => {
  for (let i = 0; i < orderListData.value.length; i++) {
    // showTime/时间差
    orderListData.value[i].showTime = getTime(
      orderListData.value[i].order_create_time
    );
  }
  showTime();
});

watch(
  () => props.orderList,
  (newVal, oldVal) => {
    orderListData.value = newVal;
    if (orderListData.value.some((item) => item.order_status === "0")) {
      for (let i = 0; i < orderListData.value.length; i++) {
        orderListData.value[i].showTime = getTime(
          orderListData.value[i].order_create_time
        );
      }
      showTime();
    } else {
      timer.value.forEach((item) => {
        clearInterval(item);
      });
    }
  }
);

// 状态
const statusList = ref([
  {
    label: "待付款",
    value: "0",
  },
  {
    label: "待发货",
    value: "1",
  },
  {
    label: "待收货",
    value: "2",
  },
  {
    label: "退货",
    value: "3",
  },
]);
onUnmounted(() => {
  timer.value.forEach((item) => {
    clearInterval(item);
  });
});

// 格式化数据
const initRow = (arr, type) => {
  const obj = arr.find((item) => item.value === type);
  return obj ? obj.label : "--";
};

const timer = ref([]); // 定时器数组
//获取倒数计时的时间差
const getTime = (createTime) => {
  createTime = Date.parse(new Date(createTime)); //parse方法只能精确到秒,也就是转成时间戳,
  //后面三位数是000,比如本来是124141,精确成了124000
  let timeDate = Date.parse(new Date());
  return createTime + 30 * 60 * 1000 - timeDate;
};

//开启定时器
const showTime = () => {
  let flag = true;
  for (let i = 0; i < orderListData.value.length; i++) {
    if (
      orderListData.value[i].order_status === "0" &&
      orderListData.value[i].showTime >= 0
    ) {
      let time = orderListData.value[i].showTime;
      if (flag) {
        time -= 1000;
        updateOrderTime(i, time);
        flag = false;
      }
      let timerId = setInterval(() => {
        time -= 1000;
        if (time >= 0) {
          updateOrderTime(i, time); // 只有时间变化时才更新
        } else {
          clearInterval(timerId);
        }
      }, 1000);
      timer.value.push(timerId);
    } else {
      clearInterval(timer.value[i]);
    }
  }
};

const updateOrderTime = (index, time) => {
  let timeOne = time / 1000 - 1;
  let minute = parseInt(timeOne / 60)
    .toString()
    .padStart(2, "0");
  let second = parseInt(timeOne % 60)
    .toString()
    .padStart(2, "0");
  const newTime = `${minute}:${second}`;
  orderListData.value[index].lastTime = newTime;
};
</script>

<style lang="scss" scoped>
.one-line {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
